/** 将全角数字转成半角并去掉数字分组空格 */
export function compactDigits(value: string): string {
  return value
    .replace(/[０-９]/g, (char) => String.fromCharCode(char.charCodeAt(0) - 0xfee0))
    .replace(/\s+/g, '')
}

/** 判断联系方式验证码是否完整，恢复码不使用此规则 */
export function isContactCode(value: string): boolean {
  return /^[0-9]{6}$/.test(value)
}

/** 单个原生输入框对应的六格验证码视图 */
interface CodeSelection {
  digits: ComputedRef<string[]>
  focused: Ref<boolean>
  syncSelection: () => void
  onFocus: () => void
  selectDigit: (event: MouseEvent) => void
  digitState: (index: number) => Record<string, boolean>
}

/** 在原生输入框和等宽验证码格之间同步焦点及选区 */
export function useCodeSelection(
  input: Ref<HTMLInputElement | null | undefined>,
  code: Ref<string>,
): CodeSelection {
  const focused = ref(false)
  const start = ref(0)
  const end = ref(0)
  const digits = computed(() => Array.from({ length: 6 }, (_, index) => code.value[index] ?? ''))

  /** 键盘移动、输入和外部重置都以实际选区为准 */
  function syncSelection() {
    const size = code.value.length
    start.value = Math.min(input.value?.selectionStart ?? size, size)
    end.value = Math.min(input.value?.selectionEnd ?? size, size)
  }
  watch(code, syncSelection, { flush: 'post' })

  /** 点击有数字的格子时选中该位，空格则从已有文本的末尾继续输入 */
  function selectDigit(event: MouseEvent) {
    const field = input.value
    const row = field?.nextElementSibling
    if (field && row && event.detail && field.selectionStart === field.selectionEnd) {
      const cells = Array.from(row.children)
      const index = cells.findIndex((cell) => event.clientX < cell.getBoundingClientRect().right)
      const offset = Math.min(index < 0 ? 5 : index, code.value.length)
      field.setSelectionRange(offset, Math.min(offset + 1, code.value.length))
    }
    syncSelection()
  }

  /** 同步键盘和指针操作产生的焦点 */
  function onFocus() {
    focused.value = true
    syncSelection()
  }

  /** 返回当前格的填充、选中和插入状态 */
  function digitState(index: number) {
    return {
      'is-fill': !!digits.value[index],
      'is-sel': focused.value && index >= start.value && index < end.value,
      'is-cur': focused.value && start.value === end.value && index === Math.min(5, start.value),
    }
  }
  return { digits, focused, syncSelection, selectDigit, onFocus, digitState }
}
