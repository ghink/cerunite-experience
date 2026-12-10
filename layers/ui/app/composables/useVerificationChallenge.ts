/** 描述了 useVerificationChallenge 返回的状态和操作信息 */
interface VerificationChallengeState<T extends Record<string, string>> {
  challenge: Ref<string>
  code: Ref<string>
  clear: () => void
  issue: (
    send: (snapshot: T, isCurrent: () => boolean) => Promise<{ challenge_id: string } | undefined>,
  ) => Promise<boolean>
}

/** 将验证质询和输入的代码绑定到当前请求字段 */
export function useVerificationChallenge<T extends Record<string, string>>(
  binding: () => T,
): VerificationChallengeState<T> {
  const challenge = ref('')
  const code = ref('')
  let sequence = 0

  /** 使待处理的投递响应无效并清除验证证据 */
  function clear() {
    sequence++
    challenge.value = ''
    code.value = ''
  }

  // 接收人或验证用途改变后清空旧挑战和验证码
  watch(() => JSON.stringify(binding()), clear, { flush: 'sync' })
  onScopeDispose(clear)

  /** 仅在其请求字段保持最新时接受提交的证据 */
  async function issue(
    send: (snapshot: T, isCurrent: () => boolean) => Promise<{ challenge_id: string } | undefined>,
  ) {
    // 为发送操作保留当时的绑定和序号，重新发送或切换联系方式后丢弃迟到的结果
    const current = ++sequence
    const snapshot = { ...binding() }
    try {
      const result = await send(snapshot, () => current === sequence)
      if (current !== sequence || !result) return false
      challenge.value = result.challenge_id
      code.value = ''
      return true
    } catch (failure) {
      if (current !== sequence) return false
      throw failure
    }
  }

  return { challenge, code, clear, issue }
}
