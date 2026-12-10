import type { Ref } from 'vue'

/** 描述了 usePasswordPolicy 返回的状态和操作 */
interface PasswordPolicyState {
  minLength: ComputedRef<number>
  lengthError: ComputedRef<string>
  vPasswordValidity: (element: HTMLInputElement, binding: DirectiveBinding<string>) => void
}

/** 验证新密码是否符合公共字符最小要求和 UTF-8 编码字节限制 */
export function usePasswordPolicy(password: Ref<string>): PasswordPolicyState {
  const { data } = usePublicConfig()
  const { t } = useLocale()
  const minLength = computed(() => {
    const configured = data.value?.password_min_length
    if (configured) return configured
    return 12
  })
  const lengthError = computed(() => {
    const value = password.value
    if (!value) return ''
    if (exceedsByteLimit(value, 128)) return t('ui.password_byte_limit')
    if (Array.from(value).length < minLength.value)
      return t('ui.at_least_0_characters', { 0: minLength.value })
    return ''
  })
  return { minLength, lengthError, vPasswordValidity: applyInputValidity }
}
