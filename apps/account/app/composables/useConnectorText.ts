import type { ConnectorDriver, ConnectorField } from '@cerunite/sdk/api'

/** 描述了 useConnectorText 返回的状态和操作 */
interface ConnectorTextState {
  capabilityName: (capability: string) => string
  providerName: (driver?: ConnectorDriver) => string
  providerDescription: (kind: string) => string
  fieldName: (field: ConnectorField) => string
  optionName: (value: string) => string
}

/** 提供连接器功能、提供方、字段和选项的翻译名称 */
export function useConnectorText(): ConnectorTextState {
  const { t } = useLocale()
  const capabilities: Record<string, string> = useTranslated(() => ({
    email: t('ui.email_2'),
    sms: t('ui.sms'),
    captcha: t('ui.captcha'),
    wechat: t('ui.wechat'),
    alipay: t('ui.alipay'),
    avatar: t('ui.avatar_storage'),
    webhook: t('ui.event_webhook'),
    breach: t('ui.breached_password_check'),
  }))

  const providers: Record<string, string> = useTranslated(() => ({
    sms_aliyun: t('ui.alibaba_cloud_sms'),
    sms_qcloud: t('ui.tencent_cloud_sms'),
    sms_bce: t('ui.baidu_cloud_sms'),
    sms_ucloud: t('ui.ucloud_sms'),
    sms_volc: t('ui.volcengine_sms'),
    geetest: t('ui.geetest_v4'),
    local: t('ui.local_server_storage'),
  }))

  const options: Record<string, string> = useTranslated(() => ({
    private: t('ui.private_access'),
    public: t('ui.public_bucket_cdn_direct_access'),
    logto: 'Logto HTTP SMS',
    cerunite: 'Cerunite webhook',
    starttls: 'STARTTLS',
    implicit: t('ui.implicit_tls'),
  }))
  const descriptions = useConnectorDescriptions()
  const fields = useConnectorFieldLabels()

  /** 将连接器提供的能力命名为连接器 */
  function capabilityName(capability: string) {
    return capabilities[capability] || capability
  }

  /** 命名提供方，优先使用具有翻译后名称的提供方名称 */
  function providerName(driver?: ConnectorDriver) {
    return driver ? providers[driver.kind] || driver.label : ''
  }

  /** 说明提供方的作用 */
  function providerDescription(kind: string) {
    return descriptions[kind] || ''
  }

  /** 命名一个配置字段，如果服务器提供的名称不存在则使用默认值 */
  function fieldName(field: ConnectorField) {
    if (field.key === 'signing_secret' && !field.required) return t('ui.optional_signing_secret')
    return fields[field.key] || field.label
  }

  /** 选择字段的一个选项 */
  function optionName(value: string) {
    return options[value] || value
  }

  return { capabilityName, providerName, providerDescription, fieldName, optionName }
}

/** 返回各连接器提供方的本地化说明 */
function useConnectorDescriptions(): Record<string, string> {
  const { t } = useLocale()
  return useTranslated(() => ({
    smtp: t('ui.send_email_verification_codes_sign_in_links_and_security_notices'),
    sms: t('ui.send_verification_codes_and_security_notices_through_an_sms_service'),
    sms_volc: t('ui.send_phone_verification_codes_and_account_security_notices_through_volcengine'),
    sms_ucloud: t('ui.send_phone_verification_codes_and_account_security_notices_through_ucloud'),
    sms_bce: t('ui.send_phone_verification_codes_and_account_security_notices_through_baidu'),
    sms_qcloud: t('ui.send_phone_verification_codes_and_account_security_notices_through_tencent'),
    sms_aliyun: t('ui.send_phone_verification_codes_and_account_security_notices_through_alibaba'),

    wechat: t('ui.connect_a_wechat_third_party_platform_to_accept_customer_mini'),
    alipay: t('ui.connect_an_alipay_third_party_platform_to_sign_in_users'),
    turnstile: t('ui.protect_sign_in_and_verification_code_requests_with_cloudflare_turnstile'),
    geetest: t('ui.use_geetest_v4_interactive_challenges_to_prevent_automated_sign_ins'),
    hibp: t('ui.protect_accounts_by_checking_passwords_against_known_data_breaches'),

    local: t('ui.manage_avatar_files_on_this_server_for_self_hosted_deployments'),
    s3: t('ui.store_user_avatars_in_amazon_s3_or_a_compatible_service'),
    cos: t('ui.store_user_avatars_in_tencent_cloud_cos'),
    webhook: t('ui.send_account_activity_notifications_to_your_business_service'),
  }))
}

/** 提供每个连接器配置字段的翻译名称 */
function useConnectorFieldLabels(): Record<string, string> {
  const { t } = useLocale()
  return useTranslated(() => ({
    // 邮件、短信网关和网页 hook 的投递
    host: t('ui.server_host'),
    port: t('ui.port'),
    from: t('ui.sender'),
    username: t('ui.username'),
    password: t('ui.password'),
    tls: t('ui.secure_connection'),
    client_name: t('ui.ehlo_host_name_optional'),
    endpoint: t('ui.service_endpoint'),
    authentication_header: t('ui.authentication_header'),
    webhook_format: t('ui.sms_webhook_format'),
    signing_secret: t('ui.signing_secret'),
    events: t('ui.subscribed_events'),

    // 验证与委托平台
    site_key: t('ui.site_key'),
    captcha_id: t('ui.geetest_captcha_id'),
    captcha_key: t('ui.geetest_captcha_key'),
    secret_key: t('ui.secret_key'),
    component_app_id: t('ui.third_party_platform_appid'),
    component_secret: t('ui.third_party_platform_secret'),
    callback_token: t('ui.callback_verification_token'),
    encoding_aes_key: 'EncodingAESKey',
    app_id: 'ISV AppID',
    private_key: t('ui.isv_private_key_pem'),
    public_key: t('ui.alipay_public_key_pem'),

    // 云短信提供方
    sms_app_id: 'SMS SDK AppID',
    project_id: t('ui.project_id'),
    sms_account: t('ui.sms_account'),
    globe_templates: t('ui.international_sms_templates_json_object_optional'),
    public_access_key: 'Public key',
    private_access_key: 'Private key',
    access_key: 'Access key ID',
    secret_id: 'SecretId',

    // 头像存储
    region: t('ui.region'),
    bucket: t('ui.bucket_name'),
    session_token: t('ui.session_token_optional'),
    path_style: t('ui.use_path_style_bucket_requests'),
    access: t('ui.image_access'),
    public_base_url: t('ui.public_bucket_or_cdn_url'),
    download_domain: t('ui.cos_custom_download_domain'),
  }))
}
