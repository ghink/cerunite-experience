import * as vue from 'vue'
import { loadSource, mountInstance, mountSetup } from './interaction-harness.mjs'
import { passkeyBrowser } from './account-fixtures.mjs'
import { ApiError } from './test/api-failures.mjs'
import {
  deferred,
  failureText,
  inertRecovery,
  manualClock,
  useLocale,
  useRouter,
} from './shell-fixtures.mjs'

const composables = 'layers/ui/app/composables/'
const components = 'apps/account/app/components/'
const sources = [
  ['inputValidity.ts'],
  ['useCodeSelection.ts'],
  ['usePasswordPolicy.ts'],
  ['useFeedback.ts', ['useFeedback']],
  ['useVerificationChallenge.ts'],
  ['useResendCooldown.ts'],
  ['useAuthNavigation.ts'],
  ['useAttemptGuard.ts'],
  ['useEnteredSecret.ts'],
  ['useAuthenticationFlow.ts'],
  ['useAuthenticationContext.ts'],
  ['useLatestQuery.ts'],
  ['useApplicationLogin.ts'],
  ['useAuthenticationCompletion.ts'],
  ['useAuthenticationStep.ts'],
  ['useContactCode.ts'],
  ['useEntryAlternative.ts'],
]

/** 忽略该注册，因为该测试数据未包含该注册 */
function ignored() {}

/** 提供一个 SDK，其每个调用都会保持挂起状态，直到测试完成 */
function pendingSDK() {
  const calls = []
  /** 记录一个执行的操作及其传递的参数和响应 */
  function call(operation, input = {}) {
    const task = deferred()
    const body = input.body === undefined ? undefined : JSON.parse(JSON.stringify(input.body))
    calls.push({ operation, body, params: input.params, ...task })
    return task.promise
  }
  /** 为客户端提供任何会话受众 */
  function client() {
    return { call }
  }
  return { calls, client }
}

/** 收集身份验证步骤除了要测试的可组合元素之外的其他替代元素 */
function environment(options, state) {
  const { config = { registration: true }, session = { user: {} } } = options
  /** 在接受的步骤之后，解决或保留读取的会话信息 */
  async function refresh() {
    state.refreshes++
    return typeof session === 'function' ? session() : session
  }
  /** 记录一次应用内导航及其历史模式 */
  function navigateTo(location, mode) {
    state.navigation.push(mode ? { location, options: mode } : { location })
    return options.navigate?.(location)
  }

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
    useLocale,
    useRouter,
    navigateTo,
    apiErrorMessage,
    ApiError,
    useReauthentication: inertRecovery,
    provide: ignored,
    /** 与每个参与其中的步骤一起共享该工作区的活动状态 */
    inject: () => state.activity,

    /** 读取可变的测试数据路由 */
    useRoute: () => state.route,
    /** 为浏览器协议导航提供实例 API 来源 */
    useRuntimeConfig: () => ({ public: { apiBase: 'https://issuer.example.test' } }),
    /** 提供应用拥有的文本，无需翻译规则 */
    /** 提供所编写的文本，无需选择翻译 */
    useContentText: () => ({
      /** 允许源文本保持不变 */
      text: (value) => value,
    }),
    /** 提供公共配置测试数据 */
    usePublicConfig: () => ({ data: vue.ref(config) }),

    /** 提供测试数据实例名称 */
    useBranding: () => ({ name: vue.ref('Fixture') }),
    /** 提供已登录账号的会话信息 */
    useAccount: () => ({ refresh }),
    /** 提供一个记录每个通知的 Toast 存储 */
    useToasts: () => ({
      /** 记录已发布的祝酒词 */
      show: (kind, message) => state.notices.push({ kind, message }),
    }),
  }
}

/** 围绕一个待定的 SDK、一个可变的路由和一个手动时钟构建真正的身份验证组件 */
export function authenticationWorkspace(options = {}) {
  const sdk = pendingSDK()
  const { advance, ...clock } = manualClock()
  const state = {
    route: vue.reactive({
      path: '/login',
      fullPath: '/login',
      hash: '',
      query: options.query || {},
    }),
    activity: vue.ref(0),
    navigation: [],
    notices: [],
    prompts: [],
    passkey: {},
    refreshes: 0,
  }
  const imports = { '@simplewebauthn/browser': passkeyBrowser(state.prompts, state.passkey) }

  // 加载每个可组合对象，依赖于在它之前加载的辅助组件
  const globals = { ...environment(options, state), ...clock, useCeruniteAPI: sdk.client }
  for (const [name, declarations] of sources)
    Object.assign(globals, loadSource(composables + name, globals, declarations))
  const passkeys = 'layers/ui/app/utils/passkeys.ts'
  Object.assign(globals, loadSource(passkeys, globals, undefined, false, imports))

  /** 挂载真实的步骤组件，并通过返回的绑定读取组件模型的变化 */
  function step(name, models = {}, props = {}, events = {}) {
    const bound = vue.reactive({ ...models, ...props })
    const listeners = Object.fromEntries(
      Object.keys(models).map((model) => [`update:${model}`, (value) => (bound[model] = value)]),
    )
    const path = `${components}${name}.vue`
    const instance = mountInstance(path, globals, bound, imports, { ...listeners, ...events })
    return { ...instance, bound }
  }
  /** 设置页面或容器的环境，其生命周期可以触发测试的执行 */
  function page(path, props = {}, overrides = {}) {
    const inert = {
      onMounted: ignored,
      onBeforeUnmount: ignored,
      definePageMeta: ignored,
      useHead: ignored,
    }
    return mountSetup(path, { ...globals, ...inert, ...overrides }, props, imports)
  }
  return Object.assign(state, { globals, calls: sdk.calls, advance, step, page })
}

/** 启动一个操作，让测试完成所需的流程，然后等待该操作的结果 */
export async function perform(action, settle) {
  const pending = action()
  await vue.nextTick()
  await settle()
  await pending
}

/** 提供一个延续器，用于记录每个步骤传递给流程的每一个结果 */
export function continuation() {
  const results = []
  /** 记录一个被接受的结果 */
  async function complete(result) {
    results.push(result)
  }
  return { results, complete }
}

/** 不提供人工验证，因为没有提供方的实例 */
export async function noCaptcha() {
  return undefined
}
