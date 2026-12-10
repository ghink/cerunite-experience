import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import * as vue from 'vue'
import { loadSource } from './interaction-harness.mjs'

const require = createRequire(import.meta.url)
const { createRouter, createMemoryHistory } = require('vue-router')

/** 为身份验证和退出回归测试提供了一个真正的本地路由器 */
function localRouter() {
  return createRouter({
    history: createMemoryHistory(),
    routes: ['/login', '/profile', '/security', '/authorize', '/device'].map((path) => ({
      path,
      component: {},
    })),
  })
}

/** 提供从未声明读取失败的受保护操作恢复功能 */
function inertRecovery() {
  return {
    /** 未捕获受保护的动作上下文 */
    context: () => ({}),
    /** 将所有失败留给调用视图 */
    request: () => false,
    /** 清除未受保护的动作所有者 */
    clear: () => {},
  }
}

test('security retains only supported requests and revalidates them before returning to explicit consent', async () => {
  for (const prefix of ['', 'device.']) {
    const router = localRouter()
    await router.push('/security?request=' + prefix + 'a'.repeat(43) + '&ui_locales=fr-CA')
    const navigation = loadSource('layers/ui/app/composables/useAuthNavigation.ts', {
      /** 为导航辅助工具提供本地路由器 */
      useRouter: () => router,
    })
    const reads = []
    let expired = false

    // 加载针对录音客户端的授权同意组件
    const queries = loadSource('layers/ui/app/composables/useLatestQuery.ts', {
      ...vue,
      /** 显示失败的消息 */
      apiErrorMessage: (error) => error.message,
      useReauthentication: inertRecovery,
    })
    const consent = loadSource('apps/account/app/composables/useConsentInteraction.ts', {
      ...vue,
      ...queries,
      /** 为客户端提供交互读取内容，该内容可能会过期 */
      useCeruniteAPI: () => ({
        /** 记录每次交互，并在请求过期后失败 */
        call: async (operation) => {
          reads.push(operation)

          if (expired) throw new Error('expired fixture request')
          return {
            client: { name: 'Fixture' },
            authenticated: true,
            scopes: ['openid'],
            device: !!prefix,
          }
        },
      }),
    })

    const pending = loadSource('apps/account/app/composables/usePendingAuthorisation.ts', {
      ...vue,
      ...navigation,
      ...consent,
      /** 跳过挂载回调，采用显式加载方式 */
      onMounted: () => {},
      /** 通过本地路由器发送授权同意流程 */
      navigateTo: (target) => router.push(target),
    })
    const scope = vue.effectScope()
    const task = scope.run(() =>
      pending.usePendingAuthorisation(
        () => router.currentRoute.value.query.request,
        async () => {},
        () => router.currentRoute.value.query.ui_locales,
      ),
    )

    // 在重新验证失败时保持安全性
    await task.load()
    expired = true
    await task.continueAuthorisation()
    assert.equal(router.currentRoute.value.path, '/security')
    assert.equal(task.interaction.value, null)
    assert.equal(task.error.value, 'expired fixture request')

    // 在请求再次有效时，返回明确的授权同意
    expired = false
    await task.continueAuthorisation()
    assert.equal(router.currentRoute.value.path, prefix ? '/device' : '/authorize')
    assert.equal(router.currentRoute.value.query.request, prefix + 'a'.repeat(43))
    assert.equal(router.currentRoute.value.query.ui_locales, 'fr-CA')
    assert.equal(reads.length, 3)
    assert.ok(
      reads.every(
        (operation) =>
          operation === (prefix ? 'getDeviceInteractionById' : 'getOidcInteractionById'),
      ),
    )

    // 丢弃不受支持的请求值
    for (const value of ['//evil.test', '/admin', ['a'.repeat(43)], 'a'.repeat(44)])
      assert.deepEqual(navigation.securityDestination(value), { path: '/security', query: {} })
    scope.stop()
  }
})
