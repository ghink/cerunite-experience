/** 保存输入的密钥，直到其输入的目的发生变化或所有者被处置为止 */
export function useEnteredSecret(binding: () => string): Ref<string> {
  const secret = ref('')

  /** 忘记输入的密码 */
  function clear() {
    secret.value = ''
  }

  watch(binding, clear, { flush: 'sync' })
  onScopeDispose(clear)
  return secret
}
