import { ref } from 'vue'

/** 标识 toast 宣布的哪个结果 */
export type ToastKind = 'error' | 'success'
/** 保存 toast 公告及其展示内容 */
export interface ToastMessage {
  /** 确定是否进行解散或暂停操作 */
  id: number
  /** 选择 toast 结果的展示方式 */
  kind: ToastKind
  /** 向用户展示公告 */
  message: string
}
interface Clock {
  /** 返回当前时钟时间 */
  now(): number
  /** 安排 toast 解散计时器 */
  set(callback: () => void, delay: number): unknown
  /** 取消预定的欢送仪式 */
  clear(handle: unknown): void
}
/** 管理 Toast 的过期时间、交互暂停以及队列容量 */
export function createToastStore(
  clock: Clock = {
    /** 读取浏览器使用的时间 */
    now: () => Date.now(),
    /** 启动浏览器计时器以关闭提示框 */
    set: (callback, delay) => setTimeout(callback, delay),
    /** 在 toast 计时器触发之前取消它 */
    clear: (handle) => {
      clearTimeout(handle as ReturnType<typeof setTimeout>)
    },
  },
): {
  items: Ref<ToastMessage[]>
  show: (kind: ToastKind, message: string) => number | undefined
  dismiss: (id: number) => void
  pause: (id: number, reason: string) => void
  resume: (id: number, reason: string) => void
} {
  const items = ref<ToastMessage[]>([])

  let sequence = 0
  const timers = new Map<
    number,
    { handle?: unknown; started: number; remaining: number; pauses: Set<string> }
  >()

  /** 取消选中 toast */
  function dismiss(id: number) {
    const timer = timers.get(id)
    if (timer?.handle !== undefined) clock.clear(timer.handle)
    timers.delete(id)
    items.value = items.value.filter((item) => item.id !== id)
  }
  /** 安排解雇仪式 */
  function arm(id: number) {
    const timer = timers.get(id)
    if (!timer) return
    timer.started = clock.now()
    timer.handle = clock.set(() => {
      dismiss(id)
    }, timer.remaining)
  }

  /** 宣布结果或重用现有的 toast */
  function show(kind: ToastKind, message: string) {
    if (!message.trim()) return
    // 重用已由重叠视图呈现的公告
    const existing = items.value.find((item) => item.kind === kind && item.message === message)
    if (existing) return existing.id
    while (items.value.length >= 3) {
      const first = items.value[0]
      if (!first) break
      dismiss(first.id)
    }

    const id = ++sequence
    items.value.push({ id, kind, message })
    timers.set(id, {
      started: clock.now(),
      remaining: kind === 'error' ? 7000 : 4000,
      pauses: new Set(),
    })
    arm(id)
    return id
  }

  /** 暂停 toast dismissal 计时器 */
  function pause(id: number, reason: string) {
    const timer = timers.get(id)
    if (!timer || timer.pauses.has(reason)) return
    if (!timer.pauses.size) {
      if (timer.handle !== undefined) clock.clear(timer.handle)
      timer.handle = undefined
      timer.remaining = Math.max(0, timer.remaining - (clock.now() - timer.started))
    }
    timer.pauses.add(reason)
  }
  /** 继续计时 toast dismissal */
  function resume(id: number, reason: string) {
    const timer = timers.get(id)
    if (!timer || !timer.pauses.delete(reason) || timer.pauses.size) return
    arm(id)
  }
  return { items, show, dismiss, pause, resume }
}
const toasts = createToastStore()
/** 返回共享的浏览器 toast 存储 */
export function useToasts(): ReturnType<typeof createToastStore> {
  return toasts
}
