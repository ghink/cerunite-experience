// cspell:ignore authorize
import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as vue from 'vue'
import { loadSource, mountSetup } from './interaction-harness.mjs'

/** 返回接口文本，保持不变 */
function untranslated(value) {
  return value
}

/** 提供测试数据接口语言，无需翻译 */
function useLocale() {
  return { t: untranslated }
}

/** 忽略该注册，因为该测试数据未包含该注册 */
function ignored() {}

/** 拒绝浏览器提示，该测试数据没有脚本处理 */
function declined() {
  return false
}

/** 评估一次翻译后的值表 */
function evaluated(factory) {
  return factory()
}

/** 一次性运行一个挂载钩子，就像挂载组件会那样 */
function immediately(callback) {
  callback()
}

/** 显示测试数据故障的稳定密钥 */
function failureKey(failure) {
  return failure.errorKey || 'request failed'
}

const drafts = loadSource('layers/ui/app/composables/useFormDraft.ts', vue)
const ui = loadSource('layers/ui/app/composables/useInterfaceErrors.ts', { useLocale })

/** 提供手动完成的网络操作 */
function deferred() {
  let resolve, reject
  const promise = new Promise((yes, no) => {
    resolve = yes
    reject = no
  })
  return { promise, resolve, reject }
}

/** 提供一个浏览器窗口，用于记录出发警告和拒绝提示 */
function fixtureWindow(hooks) {
  return {
    confirm: declined,
    /** 记录原生凭据离开警告 */
    addEventListener(event, callback) {
      hooks[event] = callback
    },
    /** 删除原生凭据删除警告功能 */
    removeEventListener(event) {
      delete hooks[event]
    },
    history: { replaceState: ignored },
  }
}

/** 将真实的共享状态辅助功能与明确的浏览器和 SDK 依赖项绑定 */
function dependencies(sdk, route) {
  const hooks = {}
  const departures = []
  const actor = vue.ref({ uid: 'actor' })
  const browser = fixtureWindow(hooks)
  const globals = { ...vue, ...ui, ...drafts, window: browser, useLocale, useTranslated: evaluated }

  // 为一名已登录浏览器的会话、路由和 SDK 提供信息
  Object.assign(globals, {
    /** 以应用上下文的形式提供 SDK */
    useNuxtApp: () => sdk,
    /** 提供反应式测试数据路由 */
    useRoute: () => route,
    /** 将已登录的账号作为共享状态 */
    useState: () => actor,
    /** 为 SDK 提供受控的响应 */
    useCeruniteAPI: () => sdk,
    apiErrorMessage: failureKey,
    onMounted: ignored,
    onBeforeUnmount: ignored,
    /** 捕获每个离开的守卫，并揭示他们的共同决定 */
    onBeforeRouteLeave(callback) {
      departures.push(callback)
      hooks.leave = () => departures.every((guard) => guard())
    },
  })

  // 加载真实的恢复、反馈、阅读和授权同意辅助工具，以应对这些依赖项
  const composables = 'layers/ui/app/composables/'
  const recovery = loadSource(`${composables}useReauthentication.ts`, globals)
  Object.assign(globals, recovery)
  Object.assign(globals, loadSource(`${composables}useFeedback.ts`, globals, ['useFeedback']))
  Object.assign(globals, loadSource(`${composables}useLatestQuery.ts`, globals))
  const mounted = { ...globals, onMounted: immediately }
  Object.assign(globals, loadSource(`${composables}useOneTimeCredential.ts`, mounted))
  Object.assign(
    globals,
    loadSource('apps/account/app/composables/useConsentInteraction.ts', globals),
  )
  return { globals, hooks, browser, recovery }
}

/** 构建用于合成请求的授权同意提示 */
function prompt(id) {
  return {
    client: { client_id: id, name: id, branding: {} },
    scopes: ['openid'],
    authenticated: true,
    reauthenticate: false,
    mfa_required: false,
    status: 'pending',
    device: id.startsWith('device.'),
    user_code: id,
  }
}

/** 加载一个授权同意页面，测试人员手动完成阅读和决策环节 */
function consentPage(page, firstID) {
  // 地址以及记录测试所检查的内容
  const requests = []
  const navigation = []
  const route = vue.reactive({
    path: `/${page}`,
    fullPath: `/${page}?request=${firstID}`,
    query: { request: firstID },
  })

  // 一个 SDK，其每个答案都由测试确定
  const sdk = {
    /** 独立控制读取和写入操作 */
    call(operation, input) {
      const task = deferred()
      requests.push({ operation, input: structuredClone(input), ...task })
      return task.promise
    },
  }

  // 该页面列出了设置的合作者
  const component = mountSetup(`apps/account/app/pages/${page}.vue`, {
    ...dependencies(sdk, route).globals,
    ...loadSource('layers/ui/app/composables/useApplicationScopes.ts', { ...vue, useLocale }),
    ...loadSource('layers/ui/app/composables/useAuthNavigation.ts'),
    /** 提供授权同意页面所使用的签发方来源 */
    useRuntimeConfig: () => ({ public: { apiBase: 'https://issuer.example.test' } }),
    /** 显示应用文本保持不变 */
    useContentText: () => ({ text: untranslated }),
    /** 提供测试数据品牌名称 */
    useBranding: () => ({ name: vue.ref('Fixture') }),
    /** 提供未处于会话状态的登录账号 */
    useAccount: () => ({
      user: vue.ref({ uid: 'actor' }),
      /** 在不进行读取的情况下响应会话刷新 */
      refresh: async () => ({}),
    }),
    /** 记录页面所需的每个导航操作 */
    navigateTo: (location) => navigation.push(location),
  })

  /** 更改地址名称的请求 */
  async function address(id) {
    route.query.request = id
    route.fullPath = `/${page}?request=${id}`
    await vue.nextTick()
  }
  return { requests, navigation, component, address }
}

for (const page of ['authorize', 'device']) {
  test(`${page} switches the request resource and discards old read and consent responses`, async () => {
    const [firstID, secondID, thirdID] = ['first', 'second', 'third'].map(
      (id) => (page === 'device' ? 'device.' : '') + id.padEnd(43, 'a'),
    )
    const { requests, navigation, component, address } = consentPage(page, firstID)
    try {
      // 在第二个请求之后返回的第一个请求的读取结果将被丢弃
      const firstLoad = component.state.load()
      await vue.nextTick()
      await address(secondID)
      assert.equal(component.state.interaction.value, null)
      requests[1].resolve(prompt(secondID))
      await new Promise((resolve) => setImmediate(resolve))
      requests[0].resolve({ ...prompt(firstID), authenticated: false })
      await firstLoad
      assert.equal(component.state.interaction.value.client.client_id, secondID)
      assert.deepEqual(navigation, [])

      // 关于第三个请求之后的第二个请求的决策将被忽略
      if (page === 'device') component.state.confirmed.value = true
      const deciding = component.state.decide(true)
      assert.equal(requests[2].input.params.id, secondID)
      await address(thirdID)
      assert.equal(component.state.interaction.value, null)
      if (page === 'device') assert.equal(component.state.confirmed.value, false)
      requests[3].resolve(prompt(thirdID))
      await new Promise((resolve) => setImmediate(resolve))
      const decided = { status: 'approved', redirect_uri: 'https://issuer.example.test/callback' }
      requests[2].resolve(
        page === 'device' ? { status: decided.status } : { redirect_uri: decided.redirect_uri },
      )
      await deciding

      assert.equal(component.state.interaction.value.client.client_id, thirdID)
      assert.equal(component.state.interaction.value.status, 'pending')
      assert.deepEqual(navigation, [])
    } finally {
      component.close()
    }
  })
}

test('switching to a device request discards the pending browser prompt before accepting decisions', async () => {
  const browser = 'pending'.padEnd(43, 'a')
  const device = 'device.' + browser
  const { requests, navigation, component, address } = consentPage('authorize', browser)
  try {
    const loading = component.state.load()
    await vue.nextTick()
    await address(device)
    assert.deepEqual(navigation, [{ path: '/device', query: { request: device } }])
    requests[0].resolve(prompt(browser))
    await loading

    await component.state.decide(false)
    assert.equal(component.state.interaction.value, null)
    assert.deepEqual(
      requests.map((call) => call.operation),
      ['getOidcInteractionById'],
    )
  } finally {
    component.close()
  }
})
