import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import * as vue from 'vue'
import { accountWorkspace, fixtureAccount } from './account-fixtures.mjs'
import { loadSource, mountSetup } from './interaction-harness.mjs'
import { failureText, renderMarkup, useLocale } from './shell-fixtures.mjs'

const require = createRequire(import.meta.url)
const { ApiError, ErrApiNetwork, ErrApiRejected } = require('@cerunite/sdk/api')
const aborted = Symbol('aborted navigation')
const overview = { fullPath: '/' }
const security = { path: '/security', fullPath: '/security', query: {} }
const management = { path: '/admin/users', fullPath: '/admin/users', query: {} }

/** 会话端点的构建失败 */
function outage(status = 503) {
  return new ApiError(status ? ErrApiRejected : ErrApiNetwork, {
    status,
    publicMessage: 'Service unavailable',
  })
}

/** 提供共享的应用状态、toast 以及处理真正的导航失败的辅助功能 */
function shell(firstLoad = false) {
  const states = new Map()
  const notices = []
  const application = { isHydrating: firstLoad }
  /** 为每个键返回一个共享状态引用 */
  function useState(key, initial) {
    if (!states.has(key)) states.set(key, vue.ref(initial()))
    return states.get(key)
  }
  /** 记录每篇发布的公告 */
  function show(kind, message) {
    notices.push({ kind, message })
  }

  const globals = {
    ...vue,
    useLocale,
    useState,
    apiErrorMessage: failureText,
    /** 提供录音 toast 存储 */
    useToasts: () => ({ show }),
    /** 标记导航，中间件已取消 */
    abortNavigation: () => aborted,
    /** 提供该应用，其首次渲染可能仍在进行中 */
    useNuxtApp: () => application,
  }
  Object.assign(globals, loadSource('layers/ui/app/composables/useNavigationFailure.ts', globals))
  return { globals, notices, application, failure: globals.useNavigationFailure().failure }
}

/** 加载针对脚本化账号和管理员会话的路由中间件 */
function middleware(name, fixture, sessions) {
  const redirects = []
  /** 记录由中间件选择的重定向 */
  function navigateTo(location) {
    redirects.push(location)
    return location
  }
  /** 为受保护的目标构建登录位置 */
  function loginDestination(request, next) {
    return { path: '/login', query: { next } }
  }

  const guard = loadSource(`apps/account/app/middleware/${name}.ts`, {
    ...fixture.globals,
    ApiError,
    navigateTo,
    loginDestination,
    /** 展开中间件定义 */
    defineNuxtRouteMiddleware: (handler) => handler,
    /** 提供脚本化的账号会话 */
    useAccount: () => sessions.account,
    /** 提供脚本化的管理员会话 */
    useAdmin: () => sessions.admin,
    /** 提供一个仅包含脚本化提升请求的 SDK */
    useCeruniteAPI: () => ({ call: sessions.elevate }),
  }).default
  return { guard, redirects }
}

/** 提供一个账号会话，其刷新遵循脚本化的结果 */
function accountSession(outcome) {
  const user = vue.ref(null)
  /** 应用脚本化的会话结果 */
  async function refresh() {
    const result = outcome()
    user.value = result?.user ?? null
    return result
  }
  return { user, refresh }
}

test('a failed session check on first load lets the visitor retry the request', async () => {
  const fixture = shell(true)
  let available = false
  const sessions = {
    account: accountSession(() => {
      if (!available) throw outage()
      return { user: { uid: 'actor' } }
    }),
  }
  const { guard, redirects } = middleware('auth', fixture, sessions)

  // Nuxt 首先从已解析的地址运行中间件，然后再展示任何内容
  assert.equal(await guard(security, security), undefined)
  assert.deepEqual(fixture.failure.value, {
    message: 'Service unavailable',
    target: '/security',
    blocking: true,
  })
  assert.deepEqual(fixture.notices, [])

  // 首次渲染后重试会保持阻塞状态，直到验证成功
  fixture.application.isHydrating = false
  assert.equal(await guard(security, security), undefined)
  assert.equal(fixture.failure.value.blocking, true)
  available = true
  assert.equal(await guard(security, security), undefined)
  assert.equal(fixture.failure.value, null)
  assert.deepEqual(redirects, [])
})

test('leaving a blocked address never reveals a page whose check failed', async () => {
  const fixture = shell(true)
  const sessions = {
    account: accountSession(() => {
      throw outage()
    }),
  }
  const { guard } = middleware('auth', fixture, sessions)
  const profile = { path: '/profile', fullPath: '/profile', query: {} }

  await guard(security, security)
  fixture.application.isHydrating = false
  assert.equal(await guard(profile, security), undefined)
  assert.deepEqual(fixture.failure.value, {
    message: 'Service unavailable',
    target: '/profile',
    blocking: true,
  })
  assert.deepEqual(fixture.notices, [])
})

test('a failed session check during in-application navigation keeps the page and explains why', async () => {
  const fixture = shell()
  const sessions = {
    account: accountSession(() => {
      throw outage(0)
    }),
  }
  const { guard } = middleware('auth', fixture, sessions)

  assert.equal(await guard(security, overview), aborted)
  assert.equal(fixture.failure.value.blocking, false)
  assert.deepEqual(fixture.notices, [
    { kind: 'error', message: '暂时无法打开该页面。\nService unavailable' },
  ])
})

test('signed-out visitors are still redirected to sign in', async () => {
  const fixture = shell()
  const { guard, redirects } = middleware('auth', fixture, { account: accountSession(() => null) })

  assert.deepEqual(await guard(security, overview), {
    path: '/login',
    query: { next: '/security' },
  })
  assert.equal(redirects.length, 1)
  assert.equal(fixture.failure.value, null)
})

/** 解决无管理员会话问题 */
async function noSession() {
  return null
}

/** 拒绝，状态为给定状态 */
function failing(status) {
  return () => Promise.reject(outage(status))
}

/** 为已登录的管理员加载管理员中间件 */
function administratorGuard(fixture, admin, elevate) {
  const sessions = {
    account: accountSession(() => ({ user: { uid: 'actor', admin: true } })),
    admin: {
      refresh: admin,
      /** 丢弃未建立当前管理员的会话 */
      clear() {},
    },
    elevate,
  }
  return middleware('admin', fixture, sessions)
}

test('administrator navigation starts both session reads before waiting on either one', async () => {
  const fixture = shell()
  const started = []
  let finishAccount
  const account = {
    user: vue.ref(null),
    /** 保持账号会话的读取状态，直到两个请求都开始执行 */
    refresh() {
      started.push('account')
      return new Promise((resolve) => {
        finishAccount = () => {
          account.user.value = { uid: 'actor', admin: true }

          resolve({ user: account.user.value })
        }
      })
    },
  }
  const admin = {
    /** 在账号会话进行中时返回管理员权限 */
    async refresh() {
      started.push('administrator')
      return { user: { uid: 'actor' } }
    },
  }
  const { guard, redirects } = middleware('admin', fixture, { account, admin })
  const decision = guard(management, overview)
  assert.deepEqual(started, ['account', 'administrator'])
  finishAccount()
  assert.equal(await decision, undefined)
  assert.deepEqual(redirects, [])
})

test('administrator checks report session and elevation failures without throwing', async () => {
  const scenarios = [
    [failing(503), noSession],
    [noSession, failing(500)],
  ]

  for (const [admin, elevate] of scenarios) {
    const fixture = shell()
    const { guard, redirects } = administratorGuard(fixture, admin, elevate)

    assert.equal(await guard(management, overview), aborted)
    assert.equal(fixture.failure.value.target, '/admin/users')
    assert.equal(fixture.notices.length, 1)
    assert.deepEqual(redirects, [])
  }
})

test('an account switched in another tab retains its existing administrator session', async () => {
  const previous = fixtureAccount({ uid: 'previous', admin: true })
  const current = fixtureAccount({ uid: 'current', admin: true })
  const workspace = accountWorkspace({
    user: previous,
    handlers: {
      /** 报告在另一个标签页中选择的账号 */
      getAuthSession: () => ({ user: current, csrf_token: 'account-proof' }),
      /** 报告所选账号的管理员会话信息 */
      getAdminAuthSession: () => ({ user: current, csrf_token: 'administrator-proof' }),
    },
  })

  const account = workspace.globals.useAccount()
  const admin = workspace.globals.useAdmin()
  const { guard, redirects } = middleware('admin', shell(), {
    account,
    admin,
    elevate: failing(500),
  })
  assert.equal(await guard(management, overview), undefined)
  assert.equal(admin.user.value.uid, current.uid)
  assert.deepEqual(redirects, [])
})

test('a refused elevation still leads to administrator verification', async () => {
  const fixture = shell()
  const { guard } = administratorGuard(fixture, noSession, failing(403))

  assert.deepEqual(await guard(management, overview), {
    path: '/admin/verify',
    query: { next: '/admin/users' },
  })
  assert.equal(fixture.failure.value, null)
})

test('reloading administrator verification resumes an existing administrator session', async () => {
  const fixture = shell(true)
  Object.assign(fixture.globals, loadSource('layers/ui/app/composables/useAuthNavigation.ts'))
  const { guard, redirects } = administratorGuard(
    fixture,
    () => ({ user: { uid: 'actor' } }),
    failing(500),
  )
  const verify = { path: '/admin/verify', fullPath: '/admin/verify', query: {} }
  assert.equal(await guard(verify, overview), '/admin')
  assert.deepEqual(redirects, ['/admin'])
})

/** 为当前地址挂载应用外壳时遇到阻塞故障 */
function blockedShell(fixture, navigation) {
  fixture.failure.value = { message: 'Service unavailable', target: '/security', blocking: true }
  return mountSetup('apps/account/app/app.vue', {
    ...fixture.globals,
    /** 读取会话检查失败的地址 */
    useRoute: () => ({ path: '/security', fullPath: '/security', query: {}, hash: '' }),
    /** 提供已加载的公共配置 */
    usePublicConfig: () => ({ status: vue.ref('ready'), load: noSession }),
    /** 记录重复的导航行为 */
    navigateTo: (location, options) => navigation.push({ location, options }),
  })
}

test('the application shell retries a blocked address in place', async () => {
  const fixture = shell()
  const navigation = []
  const view = blockedShell(fixture, navigation)
  try {
    assert.equal(view.state.unavailable.value, true)
    await view.state.retry()
    assert.deepEqual(navigation, [
      {
        location: { path: '/security', query: {}, hash: '', force: true },
        options: { replace: true },
      },
    ])

    fixture.failure.value = null
    assert.equal(view.state.unavailable.value, false)
  } finally {
    view.close()
  }
})

/** 渲染一个失败状态的错误页面 */
function errorPage(status) {
  return renderMarkup(
    'apps/account/app/error.vue',
    {
      useLocale,
      /** 忽略文档元数据 */
      useHead() {},
      /** 忽略焦点钩子 */
      onMounted() {},
    },
    { error: { status } },
  )
}

test('the error page is localised and offers retry only when repeating can help', async () => {
  const failed = await errorPage(500)
  assert.match(failed, /页面出现问题/)
  assert.match(failed, /<button[^>]*>重试<\/button>/)
  assert.match(failed, /<button[^>]*>前往账号中心<\/button>/)

  const missing = await errorPage(404)
  assert.match(missing, /找不到这个页面/)
  assert.doesNotMatch(missing, /重试<\/button>/)
  assert.match(missing, /<button[^>]*>前往账号中心<\/button>/)
})

test('addresses served only by the unmatched route page are not return targets', () => {
  /** 解析每条路径，将未知的路径标记为由不匹配的路由页面提供 */
  function resolve(value) {
    const known = ['/profile', '/admin/users'].includes(value)
    return {
      path: value,
      fullPath: value,
      matched: [{ path: known ? value : '/:slug(.*)*', meta: known ? {} : { unmatched: true } }],
    }
  }
  const navigation = loadSource('layers/ui/app/composables/useAuthNavigation.ts', {
    /** 提供测试数据路由器 */
    useRouter: () => ({ resolve }),
  })

  assert.equal(navigation.safeReturnTarget('/profile'), '/profile')
  assert.equal(navigation.safeReturnTarget('/no-such-page'), '/')
  assert.equal(navigation.safeReturnTarget('/admin/no-such-page', true), '/admin')
  assert.equal(navigation.safeReturnTarget('/admin/users', true), '/admin/users')
})
