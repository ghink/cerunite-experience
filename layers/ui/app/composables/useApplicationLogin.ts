import type { ConsentInteraction } from '@cerunite/sdk/api'
import { ApiError } from '@cerunite/sdk/api'

const endedRequestCodes = [
  'authorisation_request_expired',
  'device_authorisation_expired',
  'application_login_expired',
]

/** 描述了 useApplicationLogin 返回的状态和操作信息 */
interface ApplicationLoginState {
  interaction: ShallowRef<ConsentInteraction | null>
  loading: Ref<boolean>
  error: Ref<string>
  expired: Ref<boolean>
  load: () => Promise<void>
}

/** 读取应用中的登录页面，并判断其请求是否已经结束 */
export function useApplicationLogin(request: () => string): ApplicationLoginState {
  const sdk = useCeruniteAPI('account')

  // 同意页只接受当前授权请求的查询结果，地址变化时重新读取
  const query = useLatestQuery<ConsentInteraction | null>(null)
  const expired = ref(false)

  /** 读取一个请求的互动过程，并记录屏幕上的请求已结束 */
  async function read(id: string, signal: AbortSignal) {
    const operation = id.startsWith('device.')
      ? 'getDeviceInteractionById'
      : 'getOidcInteractionById'
    try {
      return await sdk.call(operation, { params: { id }, signal })
    } catch (failure) {
      const ended =
        failure instanceof ApiError && endedRequestCodes.includes(failure.errorCode || '')
      if (ended && !signal.aborted && id === request()) expired.value = true
      throw failure
    }
  }

  /** 读取当前请求的应用，如果页面没有请求，则显示为空 */
  async function load() {
    const id = request()
    expired.value = false
    query.reset()
    if (id) await query.load((signal) => read(id, signal))
  }
  watch(request, load, { immediate: true })

  return { interaction: query.data, loading: query.loading, error: query.error, expired, load }
}
