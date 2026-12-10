import type { ApiResponse } from '@cerunite/sdk/api'
import { ApiError, type ConsentInteraction } from '@cerunite/sdk/api'

/** 标识过期的浏览器和设备授权请求 */
function expiredInteraction(failure: unknown) {
  return (
    failure instanceof ApiError &&
    (failure.errorCode === 'authorisation_request_expired' ||
      failure.errorCode === 'device_authorisation_expired')
  )
}

/** 描述了 useConsentInteraction 返回的状态和操作 */
interface ConsentInteractionState {
  interaction: ShallowRef<ConsentInteraction | null>
  loading: Ref<boolean>
  error: Ref<string>
  restartRequired: Ref<boolean>
  load: (onConsumed?: (target: string) => void) => Promise<ConsentInteraction | null>
  decide: (
    accept: boolean,
  ) => Promise<ApiResponse<'postDeviceInteractionById' | 'postOidcInteractionById'> | null>
}

/** 仅加载当前所选授权请求的浏览器授权同意证据 */
export function useConsentInteraction(
  request: () => string,
  refreshSession: () => Promise<unknown>,
): ConsentInteractionState {
  const sdk = useCeruniteAPI('account')

  // 同意页只接受当前授权请求的查询结果，地址变化时重新读取
  const query = useLatestQuery<ConsentInteraction | null>(null)
  const restartRequired = ref(false)
  let active = true
  onScopeDispose(() => {
    active = false
  })

  // 绑定对象一变就使在途请求失效，避免上一笔操作的结果落到新页面
  watch(request, query.reset, { flush: 'sync' })

  /** 读取授权提示，并在当前视图为浏览器请求时报告已消耗的资源 */
  async function readPrompt(
    target: string,
    signal: AbortSignal,
    onConsumed?: (target: string) => void,
  ): Promise<ConsentInteraction> {
    const device = target.startsWith('device.')
    const operation = device ? 'getDeviceInteractionById' : 'getOidcInteractionById'

    try {
      const received = await sdk.call(operation, { params: { id: target }, signal })
      if (device !== (received.device === true)) throw ErrAuthorisationRequestInvalid
      return received
    } catch (failure) {
      if (active && !signal.aborted && target === request() && failure instanceof ApiError) {
        if (expiredInteraction(failure)) restartRequired.value = true
        if (!device && failure.errorCode === 'interaction_consumed') onConsumed?.(target)
      }
      throw failure
    }
  }

  /** 加载选定的请求，并仅返回当前视图所接受的结果 */
  async function load(onConsumed?: (target: string) => void): Promise<ConsentInteraction | null> {
    const target = request()
    let result: ConsentInteraction | null = null
    restartRequired.value = false
    query.reset()
    await query.load(async (signal) => {
      if (!target) throw ErrAuthorisationRequestInvalid
      await refreshSession()
      result = await readPrompt(target, signal, onConsumed)
      return result
    })
    return active && target === request() && query.data.value === result ? result : null
  }

  /** 在显示请求后提交授权同意，更改后不公布结果 */
  async function decide(accept: boolean) {
    const target = request()
    const prompt = query.data.value
    if (!prompt || query.loading.value) return null
    try {
      const result = await sdk.call(
        target.startsWith('device.') ? 'postDeviceInteractionById' : 'postOidcInteractionById',
        { params: { id: target }, body: { accept } },
      )

      // 等待提交期间用户可能已经切换授权请求，只有原来的提示仍在页面上才写入结果
      if (!active || target !== request() || query.data.value !== prompt) return null
      if ('status' in result) query.data.value = { ...prompt, status: result.status }
      return result
    } catch (failure) {
      if (!active || target !== request() || query.data.value !== prompt) return null
      if (expiredInteraction(failure)) {
        query.reset()
        restartRequired.value = true
      }
      throw failure
    }
  }

  return {
    interaction: query.data,
    loading: query.loading,
    error: query.error,
    restartRequired,
    load,
    decide,
  }
}
