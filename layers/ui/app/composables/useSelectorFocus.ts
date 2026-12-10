/** 描述了 useSelectorFocus 返回的状态和操作 */
interface SelectorFocusState {
  open: Ref<boolean>
  root: Ref<HTMLElement | undefined>
  trigger: Ref<HTMLButtonElement | undefined>
  toggle: () => Promise<void>
  close: (restore?: boolean) => void
  escape: (event: KeyboardEvent) => void
  move: (event: KeyboardEvent) => void
}

/** 坐标选择器在选定或按 Escape 键后取消操作并恢复焦点 */
export function useSelectorFocus(initialFocus?: () => HTMLElement | undefined): SelectorFocusState {
  const open = ref(false)
  const root = ref<HTMLElement>()
  const trigger = ref<HTMLButtonElement>()
  let sequence = 0
  let active = true

  /** 关闭选择器，并选择性地将键盘焦点返回到触发它的一方 */
  function close(restore = true) {
    const wasOpen = open.value
    open.value = false
    const generation = ++sequence
    if (restore && wasOpen)
      void nextTick(() => {
        if (active && generation === sequence && !open.value) trigger.value?.focus()
      })
  }

  /** 打开选择器并聚焦其搜索字段或选定选项 */
  async function toggle() {
    if (open.value) {
      close()
      return
    }
    open.value = true
    const generation = ++sequence
    await nextTick()
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- 在选择器等待下一次渲染时，可以关闭或卸载
    if (!active || generation !== sequence || !open.value) return
    const target =
      initialFocus?.() ??
      root.value?.querySelector<HTMLElement>(
        '[data-selector-option][aria-current="true"], [data-selector-option][aria-pressed="true"]',
      ) ??
      root.value?.querySelector<HTMLElement>('[data-selector-option]')
    target?.focus()
  }

  /** 关闭当前选择器并阻止 Escape 键事件传递给外层表单 */
  function escape(event: KeyboardEvent) {
    if (!open.value) return
    event.preventDefault()
    event.stopPropagation()
    close()
  }

  /** 通过选项切换或使用箭头键打开选择器 */
  function move(event: KeyboardEvent) {
    const key = event.key
    const direction = key === 'ArrowDown' ? 1 : key === 'ArrowUp' ? -1 : 0
    if (!open.value) {
      if (!direction || event.target !== trigger.value) return
      event.preventDefault()
      void toggle()
      return
    }

    const options = Array.from(
      root.value?.querySelectorAll<HTMLElement>('[data-selector-option]') ?? [],
    )
    const index = options.indexOf(event.target as HTMLElement)

    // 展开后依据当前焦点和方向键选择下一个选项，支持直接跳到首尾
    if (!options.length || (!direction && (index < 0 || !['Home', 'End'].includes(key)))) return
    event.preventDefault()
    const first = key === 'Home' || (direction > 0 && index < 0)
    const last = key === 'End' || (direction < 0 && index < 0)
    const next = first
      ? 0
      : last
        ? options.length - 1
        : (index + direction + options.length) % options.length
    options[next]?.focus()
  }

  /** 当指针或键盘移出时关闭，并保留新的焦点目标 */
  function outside(event: Event) {
    if (!root.value?.contains(event.target as Node)) close(false)
  }

  onMounted(() => {
    document.addEventListener('pointerdown', outside)
    document.addEventListener('focusin', outside)
  })
  onScopeDispose(() => {
    active = false
    sequence++
    if (typeof document !== 'undefined') {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('focusin', outside)
    }
  })
  return { open, root, trigger, toggle, close, escape, move }
}
