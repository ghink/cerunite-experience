/** 提供消息可以发送的目的，以及经过翻译后的名称 */
export function useMessagePurposes(): ComputedRef<
  { id: 'register' | 'login' | 'reset' | 'security' | 'contact'; label: string }[]
> {
  const { t } = useLocale()
  return computed(() => {
    const labels: Record<MessagePurpose, string> = {
      register: t('ui.registration_code'),
      login: t('ui.sign_in_code'),
      reset: t('ui.password_reset_code'),
      contact: t('ui.contact_verification_code'),
      security: t('ui.security_change_notice'),
    }
    return messagePurposes.map((id) => ({ id, label: labels[id] }))
  })
}
