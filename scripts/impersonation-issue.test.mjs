import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import * as vue from 'vue'
import { loadSource, mountSetup } from './interaction-harness.mjs'

const require = createRequire(import.meta.url)
const { createRouter, createMemoryHistory, isNavigationFailure } = require('vue-router')
/** 提供受控的协议响应 */
function deferred() {
  let resolve, reject
  const promise = new Promise((accept, decline) => {
    resolve = accept
    reject = decline
  })
  return { promise, resolve, reject }
}

/** 执行组件操作并带有可观察的反馈 */
function feedback() {
  const busy = vue.ref(false),
    error = vue.ref(''),
    success = vue.ref('')
  /** 仅记录由主动操作返回的失败情况 */
  async function run(action) {
    if (busy.value) return
    busy.value = true
    try {
      await action()
    } catch (failure) {
      error.value = failure.message
    } finally {
      busy.value = false
    }
  }
  return { busy, error, success, run }
}

/** 提供浏览器离开、下载以及组件测试数据所需的真实路由器保护功能 */
async function environment() {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: ['/login', '/security', '/profile', '/admin'].map((path) => ({ path, component: {} })),
  })
  await router.push('/login')
  const events = new Map(),
    downloads = [],
    blobs = []
  let confirm = false

  // 使用可控制的离开提示来模拟浏览器窗口
  const browser = {
    /** 根据测试数据的判断，对离开提示作出响应 */
    confirm: () => confirm,
    /** 保留已独立注册的浏览器保护功能 */
    addEventListener(event, callback) {
      if (!events.has(event)) events.set(event, new Set())
      events.get(event).add(callback)
    },
    /** 移除仅离开组件的防护机制 */
    removeEventListener(event, callback) {
      events.get(event)?.delete(callback)
    },
  }

  // 提供框架和浏览器全局变量，由挂载的源读取
  const globals = {
    ...vue,
    /** 显示失败的消息 */
    apiErrorMessage: (failure) => failure.message,
    window: browser,
    useFeedback: feedback,

    /** 提供测试数据接口语言 */
    useLocale: () => ({
      /** 保留测试数据翻译关键词 */
      t: (value) => value,
    }),
    /** 忽略挂载的回调，除非有测试数据执行它们 */
    onMounted: () => {},
    /** 忽略卸载的回调 */
    onBeforeUnmount: () => {},
    /** 将组件的离开保护机制注册到真实路由器中 */
    onBeforeRouteLeave: (guard) => {
      const remove = router.beforeEach(() => guard())
      vue.onScopeDispose(remove)
    },

    document: {
      /** 在不打开浏览器的情况下捕获用户请求的下载内容 */
      createElement() {
        const anchor = {
          /** 记录请求的下载文件名 */
          click: () => downloads.push(anchor.download),
        }
        return anchor
      },
    },

    URL: {
      /** 保留下载的内容以供检查 */
      createObjectURL: (blob) => {
        blobs.push(blob)
        return 'blob:fixture'
      },
      /** 允许释放 fixture 对象地址 */
      revokeObjectURL: () => {},
    },
    /** 立即执行延迟的回调 */
    setTimeout: (callback) => callback(),
  }

  Object.assign(
    globals,
    loadSource('layers/ui/app/utils/saveFile.ts', globals),
    loadSource('layers/ui/app/composables/useOneTimeCredential.ts', {
      ...globals,
      /** 立即执行凭据所有者的回调函数 */
      onMounted: (callback) => callback(),
    }),
  )

  return {
    router,
    events,
    downloads,
    blobs,
    globals,
    /** 选择测试数据的明确退出决策 */
    allowDeparture(value) {
      confirm = value
    },

    /** 向每个挂载的所有者提供一个原生页面关闭事件 */
    unload() {
      let prevented = false
      const event = {
        /** 记录守卫阻止页面关闭的情况 */
        preventDefault: () => {
          prevented = true
        },
      }
      for (const callback of events.get('beforeunload') || []) callback(event)
      return prevented
    },
  }
}

/** 针对受控的发行和资源清单读取进行冒充验证 */
function impersonation(fixture, reply, inventory = async () => []) {
  const props = vue.reactive({ uid: 'first-user', eligible: true })
  const submissions = []

  const component = mountSetup(
    'apps/account/app/components/AdminImpersonation.vue',
    {
      ...fixture.globals,
      /** 独立于未保存的凭据离开，独立地确认票据 */
      useConfirmation: () => ({
        /** 接受票证操作 */
        confirm: () => true,
      }),
      /** 以测试数据中的应用名称提供应用名称 */
      useContentText: () => ({
        /** 保留服务器返回的应用名称 */
        text: (value) => value,
      }),

      /** 提供一个 SDK，该 SDK 不发放票据，并将资源清单读取的任务委托给第三方 */
      useCeruniteAPI: () => ({
        /** 记录已提交的工单请求，并回复资源清单中的每条读取信息 */
        call: (operation, input) => {
          if (operation === 'getAdminClients')
            return { items: [], total: 0, page: 1, page_size: 25 }
          if (operation !== 'postAdminUsersByUidImpersonations') return inventory()
          submissions.push({ uid: input.params.uid, body: structuredClone(input.body) })
          return reply.promise
        },
      }),
    },
    props,
  )
  component.state.clientID.value = 'first-app'
  return { props, component, submissions }
}

for (const mutation of ['application', 'user', 'dispose']) {
  test(`impersonation ${mutation} changes cannot display a late ticket`, async () => {
    const fixture = await environment(),
      reply = deferred()
    const owner = impersonation(fixture, reply)
    const issuing = owner.component.state.create()
    await Promise.resolve()
    assert.equal(owner.submissions.length, 1)
    if (mutation === 'application') owner.component.state.clientID.value = 'later-app'
    else if (mutation === 'user') owner.props.uid = 'later-user'
    else owner.component.close()
    reply.resolve({
      subject_token: 'old-ticket',
      impersonation: { id: 'old', expires_at: '2026-11-13T12:00:00Z' },
    })
    await issuing
    assert.equal(owner.component.state.rawTicket.value, '')
    assert.equal(owner.component.state.ticketTarget.value, null)
    assert.equal(owner.submissions[0].uid, 'first-user')
    assert.equal(owner.submissions[0].body.client_id, 'first-app')
    if (mutation !== 'dispose') owner.component.close()
  })
}

test('impersonation retains its target and ticket until saved, including failed inventory refresh', async () => {
  const fixture = await environment(),
    reply = deferred()
  const owner = impersonation(fixture, reply, async () => {
    throw new Error('fixture read failure')
  })
  const issuing = owner.component.state.create()
  reply.resolve({
    subject_token: 'one-use-ticket',
    impersonation: { id: 'issued', expires_at: '2026-11-13T12:00:00Z' },
  })
  await issuing

  const state = owner.component.state
  assert.deepEqual(state.ticketTarget.value, {
    id: 'issued',
    uid: 'first-user',
    clientID: 'first-app',
    expiresAt: '2026-11-13T12:00:00Z',
  })
  assert.equal(state.rawTicket.value, 'one-use-ticket')
  assert.equal(state.error.value, '')
  assert.equal(state.history.error.value, 'fixture read failure')
  assert.equal(state.history.loaded.value, false)
  await state.create()
  assert.equal(owner.submissions.length, 1)

  assert.equal(state.uncollected.value, true)
  assert.ok(isNavigationFailure(await fixture.router.push('/admin')))
  assert.equal(fixture.unload(), true)

  state.clearTicket()
  await fixture.router.push('/admin')
  assert.equal(fixture.unload(), false)
  owner.component.close()
  assert.equal(fixture.events.get('beforeunload').size, 0)
})

test('a completed impersonation issue cannot enter authentication recovery when its inventory read fails', async () => {
  const fixture = await environment(),
    reply = deferred()
  const { ApiError, ErrApiRejected } = require('@cerunite/sdk/api')
  let recoveries = 0

  // 加载带有可观察身份验证恢复的反馈
  const actions = loadSource(
    'layers/ui/app/composables/useFeedback.ts',
    {
      ...fixture.globals,
      /** 提供可观察的保护性操作恢复功能 */
      useReauthentication: () => ({
        /** 清除缺失的受保护操作所有者 */
        clear: () => {},
        /** 提供一个空的受保护操作上下文 */
        context: () => ({}),
        /** 统计尝试进入身份验证恢复的次数 */
        request: () => {
          recoveries++
          return true
        },
      }),
    },
    ['useFeedback'],
  )

  fixture.globals.useFeedback = actions.useFeedback

  // 发出一张票据，其资源清单读取需要重新验证身份
  const owner = impersonation(fixture, reply, async () => {
    throw new ApiError(ErrApiRejected, { status: 403, errorKey: 'reauthentication_required' })
  })
  const issuing = owner.component.state.create()
  reply.resolve({
    subject_token: 'collected-later',
    impersonation: { id: 'issued', expires_at: '2026-11-13T12:00:00Z' },
  })
  await issuing

  // 失败的读取信息会显示在记录列表旁边，同时问题表单保持不变
  assert.equal(owner.component.state.rawTicket.value, 'collected-later')
  assert.ok(owner.component.state.history.error.value)
  assert.equal(owner.component.state.error.value, '')
  assert.equal(recoveries, 0)
  assert.equal(owner.submissions.length, 1)
  owner.component.close()
})
