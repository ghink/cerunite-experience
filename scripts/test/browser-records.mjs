/** 构建已登录的管理员、选定的用户及其待删除状态 */
export function createBrowserAccounts() {
  const user = {
    uid: 'browser-fixture',
    display_name: 'Browser fixture',
    admin: true,
    totp_enabled: false,
    updated_at: '2026-11-12T00:00:00Z',
  }

  const targetUser = {
    uid: 'abc123456789',
    display_name: 'Target fixture',
    admin: false,
    disabled: false,
    email: '',
    phone: '',
    profile: {},
    updated_at: '2026-11-12T00:00:00Z',
    created_at: '2026-11-12T00:00:00Z',
    totp_enabled: false,
  }

  // 将账号详情和待删除状态与目录记录关联起来
  const userDetail = {
    user: targetUser,
    custom_data: {},
    has_password: true,
    passkeys: [],
    session_count: 0,
    app_count: 0,
    recovery_codes_remaining: 0,
    temporary_password_expires_at: null,
    totp_paused_until: null,
  }

  const reviewRequest = {
    id: 'deletion-request',
    user_uid: targetUser.uid,
    display_name: targetUser.display_name,
    status: 'pending',
    user_exists: true,
    created_at: '2026-11-12T00:00:00Z',
  }

  return { user, targetUser, userDetail, reviewRequest }
}

/** 构建小程序场景所使用的应用和平台记录 */
export function createBrowserApplications() {
  const application = {
    revision: 0,
    client_id: 'test-client',
    name: 'Browser application',
    application_type: 'wechat_mini',
    kind: 'public',
    redirect_uris: [],
    post_logout_redirect_uris: [],
    allowed_scopes: ['openid'],
    messaging: { routes: { email: {}, sms: {} }, code_mail_templates: null, sms_templates: null },
    branding: {},
  }
  const delegatedApplication = { ...application, client_id: 'delegated-client' }
  const platformProviders = [
    { platform: 'wechat', configured: true, component_app_id: 'component' },
  ]

  return { application, delegatedApplication, platformProviders }
}

/** 构建公共配置和可编辑的管理设置 */
export function createBrowserConfiguration(applicationURL) {
  const publicConfig = {
    brand_name: 'Browser fixture',
    brand_name_i18n: {},
    brand_tagline_i18n: {},
    brand_logo_url: '',
    brand_logo_light_url: '',
    brand_favicon_url: '',
    brand_tagline: '',
    default_locale: 'zh-CN',
    terms_url: '',
    privacy_url: '',
    account_url: applicationURL,

    // 登录页默认显示密码表单，测试的邮件发送方同时支持验证码
    registration: true,
    login_preference: 'password',
    email_enabled: true,
    sms_enabled: false,
    captcha: null,
    avatar_upload_enabled: false,
    password_min_length: 16,
    message_delivery: { email: { login: true, reset: true }, sms: {} },
  }

  // 通过版本化的安全设置和投递设置扩展公共配置
  const settings = {
    ...publicConfig,
    revision: 1,
    min_length: 16,
    min_classes: 0,
    password_max_age_days: 0,
    lockout_attempts: 5,
    lockout_window_minutes: 5,
    account_session_minutes: 43200,
    admin_session_minutes: 120,
    retention_batch: 5000,
    lockout_minutes: 5,
    block_words: [],
    allowed_email_domains: [],
    blocked_email_domains: [],

    code_mail_templates: { 'zh-CN': { subject: 'Fixture', body: '{{code}}' } },
    sms_templates: {},
    message_routes: { email: {}, sms: {} },
    message_priority: { email: [], sms: [] },
  }

  return { publicConfig, settings }
}

/** 构建审计事件标签以及被拒绝和成功的样本记录 */
export function createBrowserAudit(targetUser) {
  const auditCatalogue = [
    {
      id: 'authentication',
      label: '登录与验证',
      events: [
        { event: 'auth.login', label: '登录', target: 'user', failure_only: false },
        { event: 'auth.rejected', label: '登录请求被拒绝', target: 'none', failure_only: true },
      ],
    },
  ]

  // 包含没有账号时的失败情况，以及拥有账号时的成功登录情况
  const auditRecords = [
    {
      id: 2,
      event: 'auth.rejected',
      outcome: 'failure',
      actor: '',
      target: '',
      client_id: '',
      ip: '192.0.2.1',
      user_agent: 'Fixture',
      details: {},
      created_at: '2026-11-18T01:00:00Z',
    },

    {
      id: 1,
      event: 'auth.login',
      outcome: 'success',
      actor: targetUser.uid,
      target: targetUser.uid,
      client_id: 'test-client',
      ip: '192.0.2.1',
      user_agent: 'Fixture',
      details: {},
      created_at: '2026-11-18T00:00:00Z',
    },
  ]

  return { auditCatalogue, auditRecords }
}
