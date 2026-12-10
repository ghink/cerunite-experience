import type { JSONValue } from '@cerunite/sdk/api'

/** 描述了 useAuditText 返回的状态和操作信息 */
interface AuditTextState {
  contextName: (key: string) => string
  fieldName: (key: string) => string
  platformName: (id: string) => string
  valueText: (value: JSONValue | undefined) => string
}

/** 提供审计记录中上下文的名称和已更改字段的翻译 */
export function useAuditText(): AuditTextState {
  const { t } = useLocale()
  const context: Record<string, string> = useTranslated(() => ({
    changed_fields: t('ui.changed_settings'),
    credential_id: t('ui.credential_id'),
    credential_type: t('ui.credential_type'),
    delegated: t('ui.delegated_authorisation'),
    endpoint: t('ui.protocol_endpoint'),
    error: t('ui.reason_for_refusal'),
    http_status: t('ui.http_status_code'),
    impersonation_id: t('ui.impersonation_record'),
    operator: t('ui.operator'),
    reason: t('ui.reason'),
    request_id: t('ui.request_id'),
    requested_by: t('ui.requested_by'),
    resource_id: t('ui.resource_id'),
    response_mode: t('ui.response_mode'),
    scopes: t('ui.scopes'),
  }))

  const fields: Record<string, string> = useTranslated(() => ({
    admin: t('ui.system_administrator'),
    disabled: t('ui.disabled'),
    display_name: t('ui.nickname'),
    email_set: t('ui.email_address_set'),
    has_password: t('ui.password_set'),
    phone_set: t('ui.phone_number_set'),
    temporary_password_expires_at: t('ui.temporary_password_expiry'),
    totp_enabled: t('ui.two_step_verification_on'),
    totp_paused_until: t('ui.two_step_verification_paused_until'),
    username: t('ui.username'),
  }))

  const platforms: Record<string, string> = useTranslated(() => ({
    wechat: t('ui.wechat'),
    alipay: t('ui.alipay'),
  }))

  /** 审计记录上下文中的一条记录 */
  function contextName(key: string) {
    return context[key] || key
  }

  /** 检查账号快照中的某个字段 */
  function fieldName(key: string) {
    return fields[key] || key
  }

  /** 调用了第三方平台 */
  function platformName(id: string) {
    return platforms[id] || id
  }

  /** 将记录的值以文本形式输出，对于本身不携带文本的值使用相应的词汇表示 */
  function valueText(value: JSONValue | undefined): string {
    if (value === true) return t('ui.yes')
    if (value === false) return t('ui.no')
    if (value === null || value === undefined || value === '') return '—'
    if (Array.isArray(value) && value.every((entry) => typeof entry === 'string'))
      return value.length ? value.join(', ') : '—'
    return typeof value === 'object' ? JSON.stringify(value) : String(value)
  }

  return { contextName, fieldName, platformName, valueText }
}
