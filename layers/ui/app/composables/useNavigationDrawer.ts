/** 描述了 useNavigationDrawer 返回的状态和操作 */
interface NavigationDrawerState {
  open: Ref<boolean>
  desktop: Ref<boolean>
  panel: Ref<HTMLElement | null>
  trigger: Ref<HTMLButtonElement | null>
  modal: ComputedRef<boolean>
  hidden: ComputedRef<boolean>
  toggle: () => Promise<void>
  close: () => void
}

/** 负责响应式导航的可见性、键盘焦点设置以及操作 dismiss 的处理 */
export function useNavigationDrawer(): NavigationDrawerState {
  const open = ref(false)
  const desktop = ref(false)
  const panel = ref<HTMLElement | null>(null)
  const trigger = ref<HTMLButtonElement | null>(null)
  const modal = computed(() => open.value && !desktop.value)
  const hidden = computed(() => !open.value && !desktop.value)
  let media: MediaQueryList | undefined
  let disposed = false

  /** 返回文档中可见且启用的导航控件，按文档顺序排列 */
  function controls() {
    return Array.from(
      panel.value?.querySelectorAll<HTMLElement>(
        'a[href], button, input, select, textarea, [tabindex]',
      ) ?? [],
    ).filter(
      (element) =>
        element.tabIndex >= 0 && !element.matches(':disabled') && element.getClientRects().length,
    )
  }

  /** 关闭移动导航并返回到触发它的元素 */
  function close() {
    const restore = modal.value
    open.value = false
    if (restore)
      void nextTick(() => {
        if (!disposed && !desktop.value && !open.value) trigger.value?.focus()
      })
  }

  /** 打开移动导航并将焦点移动到其第一个控件 */
  async function toggle() {
    if (modal.value) {
      close()
      return
    }
    if (desktop.value) return
    open.value = true
    await nextTick()
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- 在焦点回调函数运行之前，抽屉可以关闭或卸载
    if (!disposed && modal.value) (controls()[0] ?? panel.value)?.focus()
  }

  /** 保持移动键盘在抽屉内的导航，并处理 Escape 键的操作 */
  function keydown(event: KeyboardEvent) {
    if (!modal.value) return
    if (event.key === 'Escape') {
      event.preventDefault()
      close()
      return
    }

    // 抽屉以模态方式打开时，让 Tab 和 Shift+Tab 在抽屉内循环移动
    if (event.key !== 'Tab') return
    const items = controls()
    const first = items[0]
    const last = items.at(-1)
    if (!first) {
      event.preventDefault()
      panel.value?.focus()
    } else if (
      !panel.value?.contains(document.activeElement) ||
      (event.shiftKey ? document.activeElement === first : document.activeElement === last)
    ) {
      event.preventDefault()
      ;(event.shiftKey ? last : first)?.focus()
    }
  }

  /** 如果外部操作将抽屉移出打开的面板，则恢复抽屉的焦点 */
  function focusin(event: FocusEvent) {
    if (modal.value && !panel.value?.contains(event.target as Node))
      (controls()[0] ?? panel.value)?.focus()
  }

  /** 在不离开隐藏面板的情况下应用断点更改 */
  function resize() {
    const focused = panel.value?.contains(document.activeElement)
    desktop.value = !!media?.matches
    open.value = false
    if (focused && !desktop.value) void nextTick(() => trigger.value?.focus())
  }

  onMounted(() => {
    media = window.matchMedia('(min-width: 1024px)')
    resize()
    media.addEventListener('change', resize)
    document.addEventListener('keydown', keydown)
    document.addEventListener('focusin', focusin)
  })
  onBeforeUnmount(() => {
    disposed = true
    media?.removeEventListener('change', resize)
    document.removeEventListener('keydown', keydown)
    document.removeEventListener('focusin', focusin)
  })

  return { open, desktop, panel, trigger, modal, hidden, toggle, close }
}
