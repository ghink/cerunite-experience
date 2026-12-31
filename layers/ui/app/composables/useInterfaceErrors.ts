import type { MessageKey } from '../i18n/runtime'

const reportedFailures = new WeakSet<object>()

/** 记录浏览器失败的情况，不包括消息、原因或请求数据 */
export function reportInterfaceFailure(
  failure: unknown,
  boundary: 'handled' | 'public-configuration' | 'uncaught',
): void {
  if (failure && typeof failure === 'object') {
    if (reportedFailures.has(failure)) return
    reportedFailures.add(failure)
  }
  console.error('Browser interface failure', { boundary })
}

/** InterfaceError 表示浏览器交互中出现的稳定故障 */
export class InterfaceError extends Error {
  /** 使用稳定的、与语言无关的代码引发失败 */
  constructor(
    readonly code: string,
    readonly field?: string,
    options?: ErrorOptions,
  ) {
    super(code.replaceAll('_', ' '), options)
    this.name = 'InterfaceError'
  }
  /** 标识一个已知可编辑的字段，但不保留其被拒绝的值 */
  withField(field: string): InterfaceError {
    return new InterfaceError(this.code, field, { cause: this.cause })
  }

  /** 保留接口消息背后的原始失败原因 */
  withCause(cause: unknown): InterfaceError {
    return new InterfaceError(this.code, this.field, { cause })
  }
}

/** 创建一个不可变的接口错误，使用标准的 Error 原型 */
function interfaceFault(code: string): InterfaceError {
  return Object.freeze(new InterfaceError(code))
}

/** ErrConfigurationInvalid 标识了无效的本地配置控制 */
export const ErrConfigurationInvalid = interfaceFault('configuration_invalid')

/** ErrPasswordMismatch 表示密码不匹配的情况 */
export const ErrPasswordMismatch = interfaceFault('password_mismatch')

/** ErrDeviceCodeInvalid 表示本地拒绝了某个设备码的格式 */
export const ErrDeviceCodeInvalid = interfaceFault('device_code_invalid')

/** 是否需要设备确认 */
export const ErrDeviceConfirmationRequired = interfaceFault('device_confirmation_required')

/** 识别缺少链接令牌 */
export const ErrLinkTokenMissing = interfaceFault('link_token_missing')

/** 识别缺少管理员会话 */
export const ErrAdminSessionMissing = interfaceFault('admin_session_missing')

/** 识别无效的授权请求 */
export const ErrAuthorisationRequestInvalid = interfaceFault('authorisation_request_invalid')

/** ErrReturnTargetInvalid 表示返回目标无效 */
export const ErrReturnTargetInvalid = interfaceFault('return_target_invalid')

/** ErrImageTooLarge 表示图片过大 */
export const ErrImageTooLarge = interfaceFault('image_too_large')

/** ErrCaptchaUnavailable 表示验证码无法使用 */
export const ErrCaptchaUnavailable = interfaceFault('captcha_unavailable')

/** ErrCaptchaLoadTimeout 表示验证码加载超时问题 */
export const ErrCaptchaLoadTimeout = interfaceFault('captcha_load_timeout')

/** ErrVerificationCancelled 表示验证操作被取消 */
export const ErrVerificationCancelled = interfaceFault('verification_cancelled')

/** ErrCaptchaIncomplete 表示验证码不完整 */
export const ErrCaptchaIncomplete = interfaceFault('captcha_incomplete')

/** ErrCaptchaTimeout 表示验证码超时问题 */
export const ErrCaptchaTimeout = interfaceFault('captcha_timeout')

/** ErrCustomDataInvalidJSON 表示自定义数据中的 JSON 格式无效 */
export const ErrCustomDataInvalidJSON = interfaceFault('custom_data_invalid_json')

/** ErrCustomDataInvalidObject 表示自定义数据无效的对象 */
export const ErrCustomDataInvalidObject = interfaceFault('custom_data_invalid_object')

/** 识别缺少账号会话 */
export const ErrAccountSessionMissing = interfaceFault('account_session_missing')

/** ErrEmailRequired 表示需要提供电子邮件地址 */
export const ErrEmailRequired = interfaceFault('email_required')

/** ErrVerificationCodeInvalid 表示验证码未填满六位数字 */
export const ErrVerificationCodeInvalid = interfaceFault('verification_code_invalid')

/** ErrVerificationCodeNotRequested 表示在请求验证码之前进行的提交 */
export const ErrVerificationCodeNotRequested = interfaceFault('verification_code_not_requested')

/** ErrPasskeyUnavailable 表示通行密钥提示出现，但浏览器或设备无法完成操作 */
export const ErrPasskeyUnavailable = interfaceFault('passkey_unavailable')

/** ErrPasskeyRegistered 标识一个已经持有该账号通行密钥的设备 */
export const ErrPasskeyRegistered = interfaceFault('passkey_registered')

/** 识别平台链接无效 */
export const ErrPlatformLinkInvalid = interfaceFault('platform_link_invalid')

/** ErrEventListInvalid 表示一种没有任何事件的事件订阅 */
export const ErrEventListInvalid = interfaceFault('event_list_invalid')

/** ErrEventUnsupported 标识了一种事件订阅，该订阅指定的事件不在目录中 */
export const ErrEventUnsupported = interfaceFault('event_unsupported')

/** ErrContentLanguageInvalid 标识内容语言无效 */
export const ErrContentLanguageInvalid = interfaceFault('content_language_invalid')

/** 识别短信映射无效 */
export const ErrSMSMappingInvalid = interfaceFault('sms_mapping_invalid')

/** ErrQueryFailed 表示资源查询失败 */
export const ErrQueryFailed = interfaceFault('query_failed')

/** ErrDiscoveryUnavailable 表示缺失或无法读取的签发方元数据 */
export const ErrDiscoveryUnavailable = interfaceFault('discovery_unavailable')

/** 验证在重新认证过程中是否出现了不同的账号 */
export const ErrVerificationAccountChanged = interfaceFault('verification_account_changed')

/** 列出每次界面失败时的消息，涉及表单、登录步骤或会话 */
function sessionMessages(t: (key: MessageKey) => string): Record<string, string> {
  return {
    configuration_invalid: t('ui.please_check_the_highlighted_field'),
    password_mismatch: t('ui.the_passwords_do_not_match'),
    device_code_invalid: t('ui.enter_a_valid_device_code'),
    device_confirmation_required: t('ui.first_confirm_that_you_initiated_this_sign_in'),
    link_token_missing: t('ui.this_link_is_missing_credentials_request_another_email'),
    admin_session_missing: t('ui.administration_session_was_not_created_verify_again'),
    authorisation_request_invalid: t(
      'ui.invalid_authorisation_request_return_to_the_original_application_and_start',
    ),
    return_target_invalid: t('ui.invalid_application_return_address'),
    email_required: t('ui.enter_your_email_address_first'),
    verification_code_invalid: t('ui.six_digit_code'),
    verification_code_not_requested: t('ui.request_a_verification_code_first'),
    passkey_unavailable: t('ui.passkeys_cannot_be_used_in_this_browser_or_on_this'),
    passkey_registered: t('ui.this_device_already_has_a_passkey_for_this_account'),

    account_session_missing: t('ui.sign_in_session_was_not_created_check_that_your_browser'),
    verification_account_changed: t('ui.the_signed_in_account_has_changed_the_original_action_was'),
    verification_cancelled: t('ui.verification_cancelled'),
    captcha_unavailable: t('ui.unable_to_load_human_verification'),
    captcha_load_timeout: t('ui.captcha_loading_timed_out_please_try_again'),
    captcha_incomplete: t('ui.human_verification_is_incomplete_try_again'),
    captcha_timeout: t('ui.human_verification_expired_try_again'),
  }
}

/** 列出每次接口失败时关于管理内容的消息列表 */
function contentMessages(t: (key: MessageKey) => string): Record<string, string> {
  return {
    image_too_large: t('ui.images_must_be_no_larger_than_5_mib'),
    custom_data_invalid_json: t('ui.custom_data_is_not_valid_json'),
    custom_data_invalid_object: t('ui.custom_data_must_be_a_json_object'),
    platform_link_invalid: t('ui.invalid_platform_authorisation_link_generate_a_new_one'),
    event_list_invalid: t('ui.select_at_least_one_event'),
    event_unsupported: t('ui.remove_the_events_that_are_not_in_the_event_catalogue'),
    content_language_invalid: t('ui.enter_a_valid_language_code_such_as_ja_fr_or'),
    sms_mapping_invalid: t('ui.sms_parameter_mappings_must_be_a_json_object_with_string'),
    discovery_unavailable: t('ui.could_not_read_the_service_s_openid_connect_discovery_document'),
  }
}

/** 在展示层面出现接口故障 */
export function interfaceErrorMessage(error: InterfaceError): string {
  const { t } = useLocale()
  const messages = { ...sessionMessages(t), ...contentMessages(t) }
  return messages[error.code] || t('ui.action_failed_try_again')
}
