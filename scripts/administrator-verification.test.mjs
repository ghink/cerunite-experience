import assert from 'node:assert/strict'
import { readdirSync } from 'node:fs'
import { test } from 'node:test'
import { createRequire } from 'node:module'
import * as vue from 'vue'
import { loadSource, mountSetup } from './interaction-harness.mjs'
import {
  accountWorkspace,
  allowPasskey,
  fixtureAccount,
  operations,
  rejection,
  verificationPrompt,
} from './account-fixtures.mjs'

const require = createRequire(import.meta.url)
const { createRouter, createMemoryHistory } = createRequire(require.resolve('nuxt/package.json'))(
  'vue-router',
)
const ui = loadSource('layers/ui/app/composables/useInterfaceErrors.ts', {
  /** 提供共享故障的未翻译接口语言 */
  useLocale: () => ({
    /** 保留共享的失败翻译关键 */
    t: (value) => value,
  }),
})
const application = {}
const accountUser = vue.ref({ uid: 'current-account' })
const reauthentication = loadSource('layers/ui/app/composables/useReauthentication.ts', {
  ...vue,
  /** 提供拥有共享验证状态的应用程序 */
  useNuxtApp: () => application,
  /** 提供路由作为共享验证上下文 */
  useRoute: () => ({ path: '/profile' }),
  /** 提供可修改的已登录账号 */
  useState: () => accountUser,
})
const feedback = loadSource(
  'layers/ui/app/composables/useFeedback.ts',
  {
    ...vue,
    ...ui,
    ...reauthentication,
    /** 提供反馈的未翻译接口语言 */
    useLocale: () => ({
      /** 保留反馈翻译键 */
      t: (value) => value,
    }),
    /** 显示接口故障并隐藏意外的故障细节 */
    apiErrorMessage: (error) =>
      error instanceof ui.InterfaceError ? ui.interfaceErrorMessage(error) : 'unexpected failure',
  },
  ['useFeedback'],
)
const routes = readdirSync(new URL('../apps/account/app/pages/', import.meta.url), {
  recursive: true,
})
  .filter((path) => path.endsWith('.vue'))
  .map((path) => ({
    path:
      '/' +
      path
        .replace(/\.vue$/, '')
        .replace(/(^|\/)index$/, '')
        .replace(/\[([^\]]+)\]/g, ':$1'),
    component: {},
  }))
const router = createRouter({ history: createMemoryHistory(), routes })
const navigation = loadSource('layers/ui/app/composables/useAuthNavigation.ts', {
  /** 为从已注册账号页面构建的路由器提供资源 */
  useRouter: () => router,
})

/** 通过临时会话验证一个接受的验证，如果读取失败则进行校验 */
async function checkVerificationReturn(next) {
  const destinations = []
  let reads = 0
  let submissions = 0
  const component = mountSetup('apps/account/app/pages/admin/verify.vue', {
    ...ui,
    ...feedback,
    ...navigation,

    /** 提供传输请求返回目标的路由 */
    useRoute: () => ({ query: { next } }),
    /** 提供未包含个人资料信息的登录账号 */
    useAccount: () => ({ user: vue.ref({}) }),
    /** 提供管理员会话刷新功能 */
    useAdmin: () => ({
      /** 解决验证成功的管理员会话 */
      refresh: async () => {
        if (++reads === 1) throw rejection(503)
        return { user: {} }
      },
    }),

    /** 提供一个软件开发包，其操作以空响应结束 */
    useCeruniteAPI: () => ({
      /** 解决任何返回空响应的操作 */
      call: async () => {
        submissions++
        return {}
      },
    }),
    /** 报告支持通行密钥的浏览器 */
    passkeysSupported: () => true,
    /** 记录每个导航目标 */
    navigateTo: async (target) => destinations.push(target),
    /** 显示短暂的读取失败 */
    apiErrorMessage: () => 'read failed',
  })

  try {
    await component.state.verify()
    assert.equal(component.state.completion.value.error, 'read failed')
    await component.state.verify()
    await component.state.resume()
    assert.equal(submissions, 1)
    assert.deepEqual(destinations, [next])
  } finally {
    component.close()
  }
}

test('administrator verification resumes every registered management route including queries', async () => {
  // 在验证后，继续执行每个已注册的管理路由
  for (const next of [
    '/admin/clients/new',
    '/admin/clients/example?tab=mini',
    '/admin/credentials',
    '/admin/deletion-requests',
    '/admin/users/abcdefghijkl',
  ]) {
    await checkVerificationReturn(next)
  }

  // 检查管理主页中的外部、未注册和身份验证目标
  for (const target of [
    'https://evil.test',
    '//evil.test',
    '/\\evil.test',
    '/admin/verify',
    '/admin/verify/',
    '/ADMIN/VERIFY',
    '/login',
    '/login/',
    '/LOGIN',
    '/profile',
    '/admin/missing',
  ]) {
    assert.equal(navigation.safeReturnTarget(target, true), '/admin')
  }

  for (const target of ['/login/', '/LOGIN', '/reset/', '/admin/verify/']) {
    assert.equal(navigation.safeReturnTarget(target), '/')
  }
})

test('an administrator without TOTP completes passkey verification without replaying password verification', async () => {
  const workspace = accountWorkspace({
    user: fixtureAccount({ uid: 'current-account', admin: true }),
    path: '/admin/users/target',
    middleware: 'admin',
  })
  allowPasskey(workspace, {})
  const component = verificationPrompt(workspace)
  const verification = workspace.globals.useReauthentication()
  let resumed = 0

  try {
    await verification.request(
      rejection(403, { errorKey: 'passkey_reauthentication_required' }),
      Symbol('sensitive operation'),
      async () => {
        resumed++
      },
    )
    assert.equal(verification.pending.value.audience, 'admin')
    assert.equal(verification.pending.value.passkeyOnly, true)

    // 在中断的操作继续之前，必须完成所需的通行密钥
    await component.state.verify()
    assert.ok(operations(workspace).includes('postAdminAuthPasskeyFinish'))
    assert.ok(!operations(workspace).includes('postAdminAuthReauth'))
    assert.equal(verification.pending.value.verified, true)
    assert.equal(resumed, 0)
    await verification.resume()
    assert.equal(resumed, 1)
    assert.equal(verification.pending.value, null)
    assert.equal(component.state.error.value, '')
  } finally {
    component.close()
  }
})
