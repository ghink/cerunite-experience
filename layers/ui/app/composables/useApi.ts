// cspell:ignore Normalized
import type { RouteLocationNormalized } from 'vue-router'
import {
  CeruniteAPI,
  ApiError,
  ErrApiTimeout,
  ErrApiNetwork,
  type ApiOperation,
  type CallArguments,
} from '@cerunite/sdk/api'
export { ApiError } from '@cerunite/sdk/api'
export type {
  AccountUser,
  SessionResult,
  LoginResult,
  CaptchaConfig,
  CaptchaProof,
  PublicConfig,
  AccountDeletionRequest,
} from '@cerunite/sdk/api'

/** 明确指定客户端受众，或让 SDK 根据操作进行选择 */
type BrowserAudience = 'account' | 'admin' | undefined

const browserClients = new WeakMap<object, CeruniteAPI>()

/** 为当前语言格式化接口和 SDK 的失败信息 */
export function apiErrorMessage(error: unknown): string {
  const { t } = useLocale()
  if (error instanceof InterfaceError) return interfaceErrorMessage(error)
  if (!(error instanceof ApiError)) {
    reportInterfaceFailure(error, 'handled')
    return t('ui.action_failed_try_again')
  }
  if (error.is(ErrApiTimeout)) return t('ui.request_timed_out_try_again_later')
  if (error.is(ErrApiNetwork)) return t('ui.unable_to_connect_check_your_network_and_try_again')
  return error.publicMessage || t('ui.request_failed_0_try_again_later', { '0': error.status })
}

/** 在 Nuxt 应用中共享一个 SDK 客户端及其实时会话凭证 */
function useBrowserClient() {
  const app = useNuxtApp()
  const existing = browserClients.get(app)
  if (existing) return existing
  const config = useRuntimeConfig()
  const accountCSRF = useState<string>('csrf-token', () => '')
  const adminCSRF = useState<string>('admin-csrf-token', () => '')
  const client = new CeruniteAPI({
    baseURL: config.public.apiBase,
    // 允许 SDK 的回环 HTTP 源用于本地部署
    allowLocalHTTP: true,
    /** 提供所选受众的 CSRF 令牌 */
    csrfToken: (audience) => (audience === 'admin' ? adminCSRF.value : accountCSRF.value),
  })
  browserClients.set(app, client)
  return client
}

/** 将每个 SDK 调用绑定到该调用位置的受众和语言 */
export function useCeruniteAPI(
  scope?: BrowserAudience,
  location?: Pick<RouteLocationNormalized, 'path' | 'query'>,
): Pick<CeruniteAPI, 'call' | 'publicConfiguration'> {
  const client = useBrowserClient()
  const { preferences } = useContentText(location)
  const { locale, instanceLocale } = useLocale()

  /** 使用提供的或当前浏览器上下文调用已注册的操作 */
  function call<K extends ApiOperation>(operation: K, ...args: CallArguments<K>) {
    const options = args[0]
    const input = {
      ...options,
      audience: options?.audience ?? scope,
      language:
        options?.language ??
        requestLanguageHeader(locale.value, preferences(), instanceLocale.value),
    }
    return client.call(operation, ...([input] as CallArguments<K>))
  }

  /** 加载当前应用程序调用的公共设置，包括语言信息 */
  function publicConfiguration() {
    return call('getPublicConfig')
  }

  return { call, publicConfiguration }
}
