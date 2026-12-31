import type { Ref } from 'vue'

/** 描述了 usePasswordPolicy 返回的状态和操作 */
interface PasswordPolicyState {
  minLength: ComputedRef<number>
  lengthError: ComputedRef<string>
  vPasswordValidity: (element: HTMLInputElement, binding: DirectiveBinding<string>) => void
}

/** 按账号密码策略区分字符数下限和编码后的字节上限 */
export function passwordLengthIssue(value: string, minimum: number): 'long' | 'short' | undefined {
  if (exceedsByteLimit(value, 128)) return 'long'
  if (Array.from(value).length < minimum) return 'short'
  return undefined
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
    const issue = passwordLengthIssue(value, minLength.value)
    if (issue === 'long') return t('ui.password_byte_limit')
    if (issue === 'short') return t('ui.at_least_0_characters', { 0: minLength.value })
    return ''
  })
  return { minLength, lengthError, vPasswordValidity: applyInputValidity }
}
