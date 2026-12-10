/** 提供应用可以请求的作用域及其翻译后的解释 */
export function useApplicationScopes(): ComputedRef<
  { key: string; label: string; description: string }[]
> {
  const { t } = useLocale()
  return computed(() => [
    {
      key: 'openid',
      label: t('ui.user_identity'),
      description: t('ui.sign_in_to_this_application'),
    },
    {
      key: 'profile',
      label: t('ui.basic_profile'),
      description: t('ui.nickname_avatar_and_profile_information'),
    },
    {
      key: 'email',
      label: t('ui.email_address'),
      description: t('ui.email_address_and_verification_status'),
    },

    {
      key: 'phone',
      label: t('ui.phone_number_2'),
      description: t('ui.phone_number_and_verification_status'),
    },
    {
      key: 'address',
      label: t('ui.postal_address'),
      description: t('ui.the_mailing_address_provided_by_the_user'),
    },
    {
      key: 'offline_access',
      label: t('ui.stay_connected'),
      description: t('ui.keep_the_application_signed_in_while_the_user_is_away'),
    },
  ])
}

/** 按原始顺序描述浏览器和设备授权同意所需的权限 */
export function useRequestedScopes(
  requested: () => readonly string[] | undefined,
): ComputedRef<{ key: string; label: string; description: string }[]> {
  const scopes = useApplicationScopes()
  const { t } = useLocale()
  return computed(() =>
    (requested() ?? []).map(
      (key) =>
        scopes.value.find((scope) => scope.key === key) ?? {
          key,
          label: key,
          description: t('ui.requested_by_this_application'),
        },
    ),
  )
}

/** 使用与应用编辑器相同的标签来命名已授权的作用域 */
export function useScopeNames(): (scope: string) => string {
  const scopes = useApplicationScopes()
  const { t } = useLocale()

  /** 返回已知作用域的标签，或自定义作用域的通用描述 */
  function scopeName(scope: string) {
    return scopes.value.find(({ key }) => key === scope)?.label ?? t('ui.other_application_access')
  }

  return scopeName
}
