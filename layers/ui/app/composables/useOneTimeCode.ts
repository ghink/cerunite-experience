/** 描述了 useOneTimeCode 返回的状态和操作 */
interface OneTimeCodeState {
  code: Ref<string>
  notice: Ref<string>
  input: Ref<HTMLInputElement | null>
  clear: () => void
  focus: () => Promise<void>
  recovery: { returnToForm: () => Promise<void> }
}

/** 保存单次的代码形式，并在验证后返回该代码给用户 */
export function useOneTimeCode(): OneTimeCodeState {
  const { t } = useLocale()
  const code = ref('')
  const notice = ref('')
  const input = ref<HTMLInputElement | null>(null)

  /** 清除输入的代码及其说明 */
  function clear() {
    code.value = ''
    notice.value = ''
  }

  /** 在代码字段渲染并启用后，将焦点移向该字段 */
  async function focus() {
    await nextTick()
    input.value?.focus()
  }

  /** 要求用新的代码替换重复的提交，该提交使用了旧的代码 */
  async function returnToForm() {
    code.value = ''
    notice.value = t('ui.identity_confirmed_a_code_can_be_used_only_once_enter')
    await focus()
  }

  return { code, notice, input, clear, focus, recovery: { returnToForm } }
}
