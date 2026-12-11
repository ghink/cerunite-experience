import type { ApiResponses } from '@cerunite/sdk/api'

/** 在目录中为某个账号的记录命名 */
type DirectoryUser = ApiResponses['getAdminUsers']['items'][number]

/** 描述新实例的公共配置 */
export function publicConfig(): ApiResponses['getPublicConfig'] {
  return {
    account_url: 'http://localhost:3000',
    avatar_upload_enabled: true,

    // 由于是新的实例，因此品牌尚未设置
    brand_favicon_url: '',
    brand_logo_light_url: '',
    brand_logo_url: '',
    brand_name: 'Cerunite',
    brand_name_i18n: null,
    brand_tagline: '',
    brand_tagline_i18n: null,

    // 登录、注册和投递都是可用的
    captcha: null,
    default_locale: 'en-GB',
    email_enabled: true,
    message_delivery: {
      email: { contact: true, login: true, register: true, reset: true },
      sms: { contact: true, login: true, register: true, reset: true },
    },
    password_min_length: 12,
    privacy_url: '',
    registration: true,
    login_preference: 'password',
    sms_enabled: true,
    terms_url: '',
  }
}

/** 将账号描述为目录中列出的内容 */
export function directoryUser(uid: string, changes: Partial<DirectoryUser> = {}): DirectoryUser {
  return {
    username: null,
    profile: {},
    uid,
    email: `${uid}@example.test`,
    phone: null,
    display_name: `Account ${uid}`,
    avatar_url: '',
    disabled: false,
    admin: false,
    totp_enabled: false,
    has_password: true,
    created_at: '2026-11-18T19:51:10.988801Z',
    last_sign_in_at: null,
    updated_at: '2026-11-18T19:51:10.988786Z',
    must_change_password: false,
    registration_client_id: '',
    ...changes,
  }
}

/** 描述目录中的一页内容 */
export function directoryPage(
  items: DirectoryUser[],
  total = items.length,
  page = 1,
): ApiResponses['getAdminUsers'] {
  return { items, total, page, page_size: 50 }
}

/** 将已注册的应用命名为控制台所读取的名称 */
type Application = ApiResponses['getAdminClientsById']

/** 已注册的公共应用 */
export function application(changes: Partial<Application> = {}): Application {
  return {
    revision: 0,
    messaging: {
      routes: { email: {}, sms: {} },
      code_mail_templates: null,
      sms_templates: null,
    },

    // 验证
    application_type: 'spa',
    name_i18n: {},
    description_i18n: {},
    description: '',
    branding: {
      display_name_i18n: null,
      display_name: '',
      logo_url: '',
      dark_logo_url: '',
      terms_url: '',
      privacy_url: '',
    },

    // 登录、注销和令牌策略
    dynamic: false,
    allow_device_authorization: false,
    allow_impersonation: false,
    frontchannel_logout_uri: '',
    frontchannel_logout_session_required: false,
    backchannel_logout_uri: '',
    backchannel_logout_session_required: false,
    access_token_seconds: 600,
    id_token_seconds: 600,
    refresh_token_days: 30,
    max_session_age_seconds: 0,
    allow_without_pkce: false,
    require_mfa: false,
    allowed_scopes: ['openid', 'profile', 'email', 'phone', 'address', 'offline_access'],

    // 注册
    client_id: 'cu_fixture0001',
    name: 'Fixture application',
    kind: 'public',
    redirect_uris: ['https://app.example.test/callback'],
    post_logout_redirect_uris: [],
    disabled: false,
    created_at: '2026-11-18T19:51:11.661449Z',
    ...changes,
  }
}

/** 描述了一个账号，包括控制台显示的关于该账号的所有信息 */
export function accountDetail(uid: string): ApiResponses['getAdminUsersByUid'] {
  return {
    app_count: 0,
    custom_data: {},
    has_password: true,
    passkeys: [],
    recovery_codes_remaining: 0,
    session_count: 0,
    temporary_password_expires_at: null,
    totp_paused_until: null,
    user: directoryUser(uid),
  }
}

/** 描述一个已登录管理员的浏览器会话，针对一个受众 */
export function session(audience: 'account' | 'admin'): ApiResponses['getAuthSession'] {
  const { last_sign_in_at, updated_at, must_change_password, registration_client_id, ...user } =
    directoryUser('operator1', { admin: true, totp_enabled: true })
  return {
    csrf_token: `${audience}-request-token`,
    session: {
      audience,
      auth_time: '2026-11-18T19:51:09.450022Z',
      expires_at: '2026-12-18T19:51:09.450022Z',
      id: `${audience}-session`,
      method: 'password+totp',
      mfa: true,
    },
    user,
  }
}
