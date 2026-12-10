import type { Application } from '@cerunite/sdk/api'

/** 描述一个应用类别及其展示方式 */
export interface ApplicationTypeOption {
  /** 标识应用类别 */
  id: Application['application_type']
  /** 为类别命名 */
  label: string
  /** 说明该类别何时适用 */
  description: string
  /** 为显示的图标命名并附上类别 */
  icon: string
}

/** 提供翻译后的应用类别及其展示方式 */
export function useApplicationTypes(): ComputedRef<ApplicationTypeOption[]> {
  const { t } = useLocale()
  return computed<ApplicationTypeOption[]>(() => [
    {
      id: 'traditional_web',
      label: t('ui.traditional_web_application_backend_integration'),
      description: t('ui.sign_in_and_manage_sessions_through_your_backend'),
      icon: 'server',
    },
    {
      id: 'spa',
      label: t('ui.single_page_application'),
      description: t('ui.a_web_application_running_in_the_browser'),
      icon: 'devices',
    },

    {
      id: 'native',
      label: t('ui.native_application'),
      description: t('ui.an_application_installed_on_a_phone_or_computer'),
      icon: 'phone',
    },
    {
      id: 'wechat_mini',
      label: t('ui.wechat_mini_program'),
      description: t('ui.sign_in_and_link_accounts_using_wechat'),
      icon: 'chat',
    },

    {
      id: 'alipay_mini',
      label: t('ui.alipay_mini_program'),
      description: t('ui.sign_in_and_link_accounts_using_alipay'),
      icon: 'grid',
    },
  ])
}
