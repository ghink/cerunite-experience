import type { LoginResult } from '@cerunite/sdk/api'

/** AuthenticationStage 描述了当前的浏览器身份验证步骤 */
type AuthenticationStage =
  { step: 'credentials' } | { step: 'mfa' | 'password-change'; challenge: string }

/** 在身份验证完成之前，响应会先询问该步骤的名称 */
function requestedStage(result: LoginResult): AuthenticationStage | null {
  if (!result.challenge_id) return null
  if (result.password_change_required)
    return { step: 'password-change', challenge: result.challenge_id }
  return result.mfa_required ? { step: 'mfa', challenge: result.challenge_id } : null
}

/** 描述了 useAuthenticationFlow 返回的状态和操作信息 */
interface AuthenticationFlowState {
  passwordChangeChallenge: ComputedRef<string>
  mfaChallenge: ComputedRef<string>
  capture: () => number
  current: (expected: number) => boolean
  restart: () => void
  advance: (result: LoginResult, expected: number) => boolean
}

/** 跟踪身份验证阶段，并在重启或上下文更改后使工作无效 */
export function useAuthenticationFlow(
  binding: () => string,
  clearCompletion?: () => void,
): AuthenticationFlowState {
  const stage = shallowRef<AuthenticationStage>({ step: 'credentials' })
  const passwordChangeChallenge = computed(() =>
    stage.value.step === 'password-change' ? stage.value.challenge : '',
  )
  const mfaChallenge = computed(() => (stage.value.step === 'mfa' ? stage.value.challenge : ''))

  // 登录上下文变化时回到凭据输入步骤，上一笔登录的挑战不能带到新流程
  const guard = useAttemptGuard(binding, () => {
    stage.value = { step: 'credentials' }
    clearCompletion?.()
  })

  /** 打开当前响应要求的步骤，并报告是否遵循了这些步骤 */
  function advance(result: LoginResult, expected: number) {
    if (!guard.current(expected)) return false
    const following = requestedStage(result)
    stage.value = following ?? { step: 'credentials' }
    return !!following
  }

  return {
    passwordChangeChallenge,
    mfaChallenge,
    capture: guard.capture,
    current: guard.current,
    restart: guard.invalidate,
    advance,
  }
}
