import { createRequire } from 'node:module'
import * as vue from 'vue'
import { loadSource, mountSetup } from './interaction-harness.mjs'
import { rejection } from './test/api-failures.mjs'
import {
  failureText,
  linkStandIn,
  manualClock,
  renderMarkup,
  standIn,
  textStandIn,
  useLocale,
} from './shell-fixtures.mjs'

const require = createRequire(import.meta.url)
const { ApiError } = require('@cerunite/sdk/api')
const composables = 'layers/ui/app/composables/'

export { rejection, renewalRequired, sessionEnded } from './test/api-failures.mjs'
const sources = [
  ['inputValidity.ts'],
  ['useCodeSelection.ts'],
  ['usePasswordPolicy.ts'],
  ['useAuthNavigation.ts'],
  ['useReauthentication.ts'],
  ['useFeedback.ts', ['useFeedback']],
  ['useConfirmedMutation.ts'],
  ['useSession.ts'],
  ['useVerificationChallenge.ts'],
  ['useResendCooldown.ts'],
  ['useReauthenticationProof.ts'],
  ['useSessionRenewal.ts'],
  ['useSessionEndingChange.ts'],
  ['useOneTimeCode.ts'],
  ['useOneTimeCredential.ts'],
  ['useRecoveryCodes.ts'],
  ['useLatestQuery.ts'],
  ['useRouteQuery.ts'],
  ['usePagedQuery.ts'],
  ['../utils/displayDate.ts'],
  ['../../../../apps/account/app/composables/useTokenInventory.ts'],
  ['useRouteTab.ts'],
  ['useListReturn.ts'],
  ['useFormDraft.ts'],
]

const qrcode = {
  /** 渲染测试数据二维码地址 */
  toDataURL: async () => 'data:image/png;base64,fixture',
}
const standIns = {
  AppIcon: standIn('i'),
  FormFeedback: standIn('output'),
  DeliveryNotice: textStandIn('output', 'message'),
  NuxtLink: linkStandIn(),
}

/** 描述一个已登录的测试数据账号，具有给定的差异 */
export function fixtureAccount(changes = {}) {
  return {
    uid: 'fixture-account',
    email: 'person@example.test',
    phone: null,
    has_password: true,
    totp_enabled: false,
    admin: false,
    ...changes,
  }
}

/** 忽略注册或浏览器调用，因为测试数据不会受到影响 */
function ignored() {}

/** 将本地路径解析为匹配的测试数据路由 */
function resolveRoute(value) {
  return { path: value, fullPath: value, matched: [{ path: value, meta: {} }] }
}

/** 提供一个软件开发工具包，其操作遵循可替换的处理程序，并记录每次调用 */
function scriptedSDK(handlers) {
  const calls = []
  /** 构建一个会话受众的客户端 */
  function client(scope = 'account') {
    /** 记录一个执行的操作，并从处理程序处返回结果 */
    async function call(operation, input = {}) {
      const query = input.query ? { query: JSON.parse(JSON.stringify(input.query)) } : {}
      calls.push({ scope, operation, body: input.body, params: input.params, ...query })
      return handlers[operation] ? handlers[operation](input, scope) : {}
    }
    return { call }
  }
  return { calls, client }
}

/** 将导航目标描述为路由所包含的路径、查询和片段 */
function routeLocation(location, current) {
  if (typeof location !== 'string') {
    const { path = current.path, query = {}, hash = '' } = location
    return { path, query: { ...query }, hash }
  }
  const address = new URL(location, 'http://fixture.test')
  const query = Object.fromEntries(address.searchParams)
  return { path: address.pathname, query, hash: address.hash }
}

/** 提供共享的应用状态、可变的路由和记录的导航信息 */
function applicationShell(path, middleware, query = {}) {
  const states = new Map()
  const navigation = []
  const guards = []
  const control = { blocked: false }
  const route = vue.reactive({ path, fullPath: path, hash: '', query, meta: { middleware } })
  /** 为每个键返回一个共享状态引用 */
  function useState(key, initial) {
    if (!states.has(key)) states.set(key, vue.ref(initial()))
    return states.get(key)
  }

  /** 将路由移动到目标位置，并获取其完整地址 */
  function move(target) {
    const search = new URLSearchParams(target.query).toString()
    Object.assign(route, target, {
      fullPath: target.path + (search ? `?${search}` : '') + target.hash,
    })
  }

  /** 记录导航路径并移动路由，除非测试数据阻止移动 */
  async function navigateTo(location) {
    navigation.push(location)
    control.observe?.(location)
    if (control.blocked) return false
    move(routeLocation(location, route))
  }

  /** 运行每条路由离开守卫，并报告它们是否都允许离开 */
  async function leave() {
    for (const guard of guards) if (!(await guard())) return false
    return true
  }
  move({ path, query, hash: '' })
  return { states, navigation, guards, control, route, useState, navigateTo, leave }
}

/** 提供遵循脚本化答案的确认信息，并在这些确认信息用尽后予以接受 */
function scriptedConfirmation(answers = []) {
  const decisions = []
  /** 记录一个请求的决策并作出回应 */
  async function confirm(request) {
    decisions.push(request)
    return answers.length ? answers.shift() : true
  }
  return { decisions, confirm }
}

/** 收集框架和浏览器替代项，每个可组合的账号都会读取这些项 */
function shellGlobals(shell, sdk, notices, confirmation) {
  const application = {}
  const failures = loadSource(composables + 'useInterfaceErrors.ts', { useLocale })
  /** 将接口故障显示为接口文本，其他故障显示为接收到的信息 */
  function apiErrorMessage(failure) {
    return failure instanceof failures.InterfaceError
      ? failures.interfaceErrorMessage(failure)
      : failureText(failure)
  }

  return {
    ...vue,
    ...failures,
    ApiError,
    useLocale,
    apiErrorMessage,
    useState: shell.useState,
    navigateTo: shell.navigateTo,
    useCeruniteAPI: sdk.client,
    finishLogout: ignored,
    onMounted: ignored,
    onBeforeUnmount: ignored,
    definePageMeta: ignored,
    useHead: ignored,
    window: { addEventListener: ignored, removeEventListener: ignored },

    /** 收集每个测试数据中的路由-离开保护以进行运行 */
    onBeforeRouteLeave: (guard) => shell.guards.push(guard),
    /** 为 Nuxt 应用提供测试数据 */
    useNuxtApp: () => application,
    /** 读取可变的测试数据路由 */
    useRoute: () => shell.route,
    /** 解析本地返回目标，作为已注册的测试数据路由 */
    useRouter: () => ({ resolve: resolveRoute }),
    /** 提供测试数据实例名称 */
    useBranding: () => ({ name: vue.ref('Fixture') }),
    /** 为公共账号策略提供其默认密码最小值 */
    usePublicConfig: () => ({
      data: vue.ref({ message_delivery: { email: { contact: true }, sms: { contact: true } } }),
      invalidate: ignored,
    }),
    /** 提供稳定的可访问性标识符 */
    useId: () => 'fixture',

    /** 提供工作区的脚本化确认信息 */
    useConfirmation: () => confirmation,

    /** 提供一个记录每个通知的 Toast 存储 */
    useToasts: () => ({
      /** 记录已发布的祝酒词 */
      show: (kind, message) => notices.push({ kind, message }),
    }),
  }
}

/** 提供测试样例可以结束并恢复的服务器端会话 */
function serverSessions(user) {
  const sessions = { account: user, admin: user.admin ? user : null, id: 'fixture-session' }
  const proofs = { account: 'account-token', admin: 'admin-token' }

  /** 响应会话读取操作，或在会话结束后に拒绝该操作 */
  function read(audience) {
    const current = sessions[audience]
    if (!current) throw rejection(401, { errorKey: 'authentication_required' })
    return { user: current, csrf_token: proofs[audience], session: { id: sessions.id } }
  }

  /** 替换一个会话的凭证，并将替换后的内容返回给调用者 */
  function renew(audience) {
    read(audience)
    proofs[audience] += '-renewed'
    return { ok: true, csrf_token: proofs[audience] }
  }

  const handlers = {
    /** 读取账号会话 */
    getAuthSession: () => read('account'),
    /** 读取管理员会话 */
    getAdminAuthSession: () => read('admin'),
    /** 更新已登录的账号会话 */
    postAuthReauth: () => renew('account'),
    /** 更新当前管理员会话 */
    postAdminAuthReauth: () => renew('admin'),
  }
  return { sessions, handlers }
}

/** 提供浏览器通行密钥提示功能，这些提示会使用测试数据响应，或者按照给定的脚本执行 */
export function passkeyBrowser(prompts, script = {}) {
  /** 记录一个提示并对其进行响应，否则将如同脚本控制的浏览器那样失败 */
  async function answer(kind, options) {
    prompts.push(kind)
    script.inspect?.(options.optionsJSON)
    if (script.failure) throw script.failure
    return { id: 'fixture-credential' }
  }
  return {
    /** 报告浏览器是否支持通行密钥 */
    browserSupportsWebAuthn: () => script.supported !== false,
    /** 报告脚本化的浏览器是否能够提供通行密钥自动填充功能 */
    browserSupportsWebAuthnAutofill: async () => script.autofill === true,
    /** 响应登录提示 */
    startAuthentication: (options) =>
      answer(options?.useBrowserAutofill ? 'autofill' : 'assertion', options),
    /** 响应注册请求 */
    startRegistration: (options) => answer('registration', options),
    WebAuthnAbortService: {
      /** 记录当前提示的取消操作 */
      cancelCeremony: () => prompts.push('cancelled'),
    },
  }
}

/** 围绕真实的会话和恢复组件构建已登录的账号工作区 */
export function accountWorkspace(options = {}) {
  const { user = fixtureAccount(), path = '/security', middleware = 'auth' } = options
  const server = serverSessions(user)
  const handlers = { ...server.handlers, ...options.handlers }
  const sdk = scriptedSDK(handlers)
  const shell = applicationShell(path, middleware, options.query)
  const confirmation = scriptedConfirmation(options.answers)
  const notices = []
  const passkeys = []
  const { advance, ...clock } = manualClock()
  const imports = {
    './useLogoutNavigation': { finishLogout: options.finishLogout ?? ignored },
    '@simplewebauthn/browser': passkeyBrowser(passkeys, options.passkey),
    qrcode: { default: qrcode },
  }

  // 加载每个可组合对象，依赖于在它之前加载的辅助组件
  const globals = { ...shellGlobals(shell, sdk, notices, confirmation), ...clock }
  const prompts = 'layers/ui/app/utils/passkeys.ts'
  Object.assign(globals, loadSource(prompts, globals, undefined, false, imports))
  for (const [name, declarations] of sources)
    Object.assign(globals, loadSource(composables + name, globals, declarations, false, imports))
  globals.useState('account-user', () => null).value = user
  if (user.admin) globals.useState('admin-user', () => null).value = user

  /** 在此工作区内部设置组件 */
  function mount(source, props = {}) {
    return mountSetup(source, globals, props, imports)
  }
  /** 在此工作区中渲染一个组件模板，并附带替代子元素 */
  function render(source, props = {}) {
    return renderMarkup(source, globals, props, standIns, imports)
  }
  return {
    ...shell,
    globals,
    handlers,
    sessions: server.sessions,
    calls: sdk.calls,
    decisions: confirmation.decisions,
    notices,
    passkeys,
    advance,
    mount,
    render,
  }
}

/** 将验证提示与可观察的本地模态元素结合 */
export function verificationPrompt(workspace) {
  // cspell:ignore Dialog
  const component = workspace.mount('apps/account/app/components/ReauthenticationDialogue.vue')
  const element = {
    open: false,
    /** 打开测试数据模态窗口 */
    showModal() {
      element.open = true
    },
    /** 关闭测试数据模态窗口 */
    close() {
      element.open = false
    },
  }
  component.state.modal.value = element
  return { ...component, element }
}

/** 用名称记录焦点的元素进行模板替换 */
export function recordFocus(reference, focused, name) {
  reference.value = {
    /** 记录关注指定的控制项 */
    focus: () => focused.push(name),
  }
}

/** 列出工作区调用的操作顺序 */
export function operations(workspace) {
  return workspace.calls.map((entry) => entry.operation)
}

/** 让待处理的观察者和已兑现的承诺完成 */
export function settle() {
  return new Promise((resolve) => setImmediate(resolve))
}

/** 在一个一次性作用域内为某个操作创建反馈 */
export function actionFeedback(workspace, options) {
  const scope = vue.effectScope()
  const feedback = scope.run(() => workspace.globals.useFeedback(options))
  /** 处理反馈信息 */
  function close() {
    scope.stop()
  }
  return { ...feedback, close }
}

/** 通过通行密钥登录工作区，并恢复指定的服务器会话 */
export function allowPasskey(workspace, restored) {
  /** 发送一个测试数据通行密钥质询 */
  function begin() {
    return { challenge_id: 'passkey-challenge', public_key: {} }
  }
  /** 接受测试数据断言并恢复会话 */
  function finish() {
    Object.assign(workspace.sessions, restored)
    return {}
  }
  Object.assign(workspace.handlers, {
    postAuthPasskeyBegin: begin,
    postAuthPasskeyFinish: finish,
    postAdminAuthPasskeyBegin: begin,
    postAdminAuthPasskeyFinish: finish,
  })
}
