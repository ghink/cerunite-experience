/** 描述了 useAttemptGuard 返回的状态和操作信息 */
interface AttemptGuardState {
  capture: () => number
  current: (expected: number) => boolean
  invalidate: () => void
  attempt: (action: (current: () => boolean) => Promise<void>) => Promise<void>
}

/** 当输入的工作发生变化时，会取消未完成的工作 */
export function useAttemptGuard(binding: () => string, clear?: () => void): AttemptGuardState {
  let sequence = 0
  let active = true

  /** 捕获当前输入的生成 */
  function capture() {
    return sequence
  }

  /** 验证某一代的工作是否仍属于当前输入范围 */
  function current(expected: number) {
    return active && expected === sequence
  }

  /** 放弃未完成的任务，清除之前输入的内容 */
  function invalidate() {
    sequence++
    clear?.()
  }

  /** 适用于当前输入，并在输入发生变化后丢弃失败的尝试 */
  async function attempt(action: (current: () => boolean) => Promise<void>) {
    const generation = sequence
    /** 验证此次尝试开始的输入是否仍然有效 */
    function unchanged() {
      return current(generation)
    }

    try {
      await action(unchanged)
    } catch (failure) {
      if (unchanged()) throw failure
    }
  }

  // 绑定值变化时立即使旧尝试失效，迟到的结果不能再更新当前表单
  watch(binding, invalidate, { flush: 'sync' })
  onScopeDispose(() => {
    active = false
    invalidate()
  })
  return { capture, current, invalidate, attempt }
}
