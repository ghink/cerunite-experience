import { createRequire } from 'node:module'
import * as vue from 'vue'
import { loadSource, mountSetup } from './interaction-harness.mjs'

const require = createRequire(import.meta.url)
const { renderToString } = require('vue/server-renderer')

/** 提供手动完成的网络操作 */
export function deferred() {
  let resolve, reject
  const promise = new Promise((accept, decline) => {
    resolve = accept
    reject = decline
  })
  return { promise, resolve, reject }
}

/** 返回带有替换参数的测试数据接口文本 */
export function plainText(source, parameters = {}) {
  return source.replace(/\{(\d+)\}/g, (match, key) => String(parameters[key] ?? match))
}

/** 提供未翻译的测试数据接口语言 */
export function useLocale() {
  return { t: plainText, locale: vue.ref('zh-CN') }
}

/** 显示测试数据失败的公共或稳定文本 */
export function failureText(failure) {
  return failure.publicMessage || failure.message
}

/** 提供从未声明失败的受保护操作恢复功能 */
export function inertRecovery() {
  return {
    /** 未捕获受保护的动作上下文 */
    context: () => ({}),
    /** 将每个失败留给调用形式 */
    request: () => false,
    /** 清除未受保护的动作所有者 */
    clear: () => {},
  }
}

/** 将真实的反馈、查询和授权同意辅助工具绑定到一个可控的 SDK 上 */
export function sharedState(sdk) {
  const supplied = {
    ...loadSource('layers/ui/app/composables/useInterfaceErrors.ts', { useLocale }),
    useLocale,
    apiErrorMessage: failureText,
    useReauthentication: inertRecovery,
    /** 提供可控制的 SDK */
    useCeruniteAPI: () => sdk,
  }

  for (const [path, names] of [
    ['layers/ui/app/composables/useFeedback.ts', ['useFeedback']],
    ['layers/ui/app/composables/useLatestQuery.ts'],
    ['apps/account/app/composables/useConsentInteraction.ts'],
    ['layers/ui/app/composables/useVerificationChallenge.ts'],
  ])
    Object.assign(supplied, loadSource(path, { ...vue, ...supplied }, names))
  return supplied
}

/** 返回原创内容，保持不变 */
function unchanged(value) {
  return value
}

/** 提供不随用户语言偏好变化的文本 */
function useContentText() {
  return { text: unchanged }
}

/** 提供测试数据实例名称 */
function useBranding() {
  return { name: vue.ref('Fixture') }
}

/** 评估一次翻译后的标签表 */
function useTranslated(factory) {
  return factory()
}

/** 忽略页面生命周期或元数据注册 */
function ignored() {}

/** 提供账号会话状态，其刷新操作会与给定的会话相关联 */
export function accountSession(user, session) {
  /** 解决测试数据会话问题 */
  async function refresh() {
    return session
  }
  return { user: vue.ref(user), refresh }
}

/** 提供由授权同意和身份验证测试数据共享的页面级辅助功能 */
export function pageHelpers() {
  const failures = loadSource('layers/ui/app/composables/useInterfaceErrors.ts', { useLocale })
  return {
    ...loadSource('layers/ui/app/composables/useAuthNavigation.ts', failures),
    ...loadSource('layers/ui/app/composables/useApplicationScopes.ts', { ...vue, useLocale }),
    useLocale,
    useContentText,
    useBranding,
    useTranslated,
    /** 为浏览器授权同意提供签发方来源信息 */
    useRuntimeConfig: () => ({ public: { apiBase: 'https://issuer.example.test' } }),
    definePageMeta: ignored,
    useHead: ignored,
    onMounted: ignored,
  }
}

/** 提供了一个导航记录器，可以保留每个目标及其历史模式 */
function navigationLog() {
  const entries = []
  /** 记录一次应用内导航 */
  function navigateTo(location, options) {
    entries.push({ location, options })
  }
  return { entries, navigateTo }
}

/** 提供浏览器与授权同意页面交互的对象 */
function consentBrowser(entries) {
  const browser = new EventTarget()
  /** 记录离开应用的协议重定向 */
  function assign(href) {
    entries.push({ external: href })
  }
  return Object.assign(browser, { location: { assign } })
}

/** 加载包含真实反馈、查询和授权同意状态的同意页面 */
export function consentPage(page, sdk, request = '') {
  const log = navigationLog()
  const account = accountSession({ uid: 'actor' }, {})
  const route = vue.reactive({
    path: `/${page}`,
    fullPath: request ? `/${page}?request=${request}` : `/${page}`,
    query: request ? { request } : {},
  })

  const browser = consentBrowser(log.entries)
  const mounted = []
  const component = mountSetup(`apps/account/app/pages/${page}.vue`, {
    ...sharedState(sdk),
    ...pageHelpers(),
    window: browser,
    navigateTo: log.navigateTo,
    /** 记录为明确投递做了准备工作 */
    onMounted: (callback) => mounted.push(callback),
    /** 读取可变的测试数据路由 */
    useRoute: () => route,
    /** 验证并提供一个已登录的账号，该账号的会话刷新成功 */
    useAccount: () => account,
  })
  return { ...component, route, navigation: log.entries, mounted, browser }
}

/** 将组件模板渲染为带有替代子组件和可选插槽内容的标记 */
export async function renderMarkup(
  path,
  globals,
  props = {},
  components = {},
  imports = {},
  slots,
) {
  const component = loadSource(path, { ...vue, ...globals }, undefined, true, imports).default
  const app = vue.createSSRApp({
    /** 使用给定的属性和插槽渲染组件 */
    render: () => vue.h(component, props, slots),
  })

  for (const [name, definition] of Object.entries(components)) app.component(name, definition)

  // 让模板调用框架会导入的辅助函数
  for (const [name, helper] of Object.entries(globals))
    if (typeof helper === 'function' && !(name in vue)) app.config.globalProperties[name] = helper
  return renderToString(app)
}

/** 提供一个替代组件，该组件会渲染其标签、属性和默认插槽 */
export function standIn(tag) {
  return {
    inheritAttrs: false,
    /** 渲染替代元素 */
    render() {
      return vue.h(tag, this.$attrs, this.$slots.default?.())
    },
  }
}

/** 提供一个替代方案，将某个属性作为其元素的文本显示 */
export function textStandIn(tag, property) {
  return {
    props: [property],
    /** 渲染属性值 */
    render() {
      return vue.h(tag, this[property])
    },
  }
}

/** 提供一个替代链接，该链接会暴露其目标地址和默认插槽 */
export function linkStandIn() {
  return {
    props: ['to'],
    /** 渲染带有目的地的链接 */
    render() {
      return vue.h('a', { href: this.to }, this.$slots.default?.())
    },
  }
}

/** 将本地路径解析为匹配的测试数据路由 */
function resolveRoute(value) {
  return { path: value, fullPath: value, matched: [{ path: value, meta: {} }] }
}

/** 解析本地返回目标，作为已注册的测试数据路由 */
export function useRouter() {
  return { resolve: resolveRoute }
}

/** 提供由测试数据控制的浏览器时钟和间隔定时器 */
export function manualClock() {
  const clock = { now: 1_000_000, tick: undefined }
  /** 读取受控的浏览器时钟 */
  function now() {
    return clock.now
  }
  /** 捕获倒计时更新回调 */
  function setInterval(callback) {
    clock.tick = callback
    return 1
  }

  /** 处理倒计时更新回调 */
  function clearInterval() {
    clock.tick = undefined
  }
  /** 在浏览器不休眠的情况下加快运行时间 */
  function advance(seconds) {
    clock.now += seconds * 1000
    clock.tick?.()
  }
  return { Date: { now, parse: Date.parse }, setInterval, clearInterval, advance }
}
