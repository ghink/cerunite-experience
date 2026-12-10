import { ApiError } from '@cerunite/sdk/api'

/** 从浏览器经过的时间计算重新发送延迟 */
export function useResendCooldown(): {
  remaining: Ref<number>
  start: (seconds: number) => void
  clear: () => void
  follow: (failure: unknown) => void
} {
  const remaining = ref(0)
  let timer: ReturnType<typeof setInterval> | undefined
  let active = true

  /** 停止倒计时并允许立即重新发送 */
  function clear() {
    if (timer) clearInterval(timer)
    timer = undefined
    remaining.value = 0
  }

  /** 启动一个以一天为限的整秒倒计时 */
  function start(seconds: number) {
    // 根据绝对截止时间计算剩余秒数，页面切到后台后也能恢复正确的倒计时
    const deadline = Date.now() + Math.min(86_400, Math.max(0, seconds)) * 1000
    /** 发布剩余的秒数，并在零时停止 */
    function update() {
      remaining.value = Math.max(0, Math.ceil((deadline - Date.now()) / 1000))
      if (!remaining.value) clear()
    }

    clear()
    if (!active) return
    update()
    if (remaining.value) timer = setInterval(update, 1000)
  }

  /** 启动限流请求的延迟 */
  function follow(failure: unknown) {
    if (failure instanceof ApiError && failure.status === 429 && failure.retryAfter !== undefined)
      start(failure.retryAfter)
  }

  onScopeDispose(() => {
    active = false
    clear()
  })
  return { remaining, start, clear, follow }
}
