import type { ConsentInteraction } from '@cerunite/sdk/api'
/** 描述了由 usePendingAuthorisation 返回的状态和操作 */
interface PendingAuthorisationState {
  request: ComputedRef<string>
  interaction: ShallowRef<ConsentInteraction | null>
  loading: Ref<boolean>
  error: Ref<string>
  load: () => Promise<ConsentInteraction | null>
  continueAuthorisation: () => Promise<void>
}

/** 在用户管理安全设置时，保留并重新验证浏览器授权同意 */
export function usePendingAuthorisation(
  value: () => unknown,
  refreshSession: () => Promise<unknown>,
  locales?: () => unknown,
): PendingAuthorisationState {
  const request = computed(() => authorisationRequest(value()))
  const consent = useConsentInteraction(() => request.value, refreshSession)

  /** 重新载入已保存的请求，此步骤不发起授权也不批准请求 */
  async function load() {
    if (!request.value) return null
    return await consent.load()
  }

  /** 返回相同的有效请求以获取用户的明确授权同意 */
  async function continueAuthorisation() {
    const interaction = await load()
    if (!interaction) return
    await navigateTo(authorisationDestination(request.value, locales?.()))
  }

  // 从安全设置返回或切换到另一笔授权时，重新读取对应请求的状态
  watch(request, () => void load(), { flush: 'sync' })
  onMounted(() => void load())
  return {
    request,
    interaction: consent.interaction,
    loading: consent.loading,
    error: consent.error,
    load,
    continueAuthorisation,
  }
}
