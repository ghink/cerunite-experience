import type {
  Application,
  ApplicationBranding,
  ApplicationInput,
  ApplicationMessaging,
  ApplicationUpdateInput,
} from '@cerunite/sdk/api'

/** 按显示顺序列出应用编辑器的各个部分 */
export const applicationSections = [
  'settings',
  'integration',
  'mini',
  'branding',
  'messaging',
  'permissions',
  'security',
  'logout',
] as const

/** 命名应用编辑器中的某个部分 */
export type ApplicationSection = (typeof applicationSections)[number]

/** 在编辑器中显示的形式中保存所有可编辑的应用设置 */
export interface ApplicationDraft {
  /** 选择应用类别 */
  application_type: Application['application_type']
  /** 选择应用程序是否可以保持秘密 */
  kind: Application['kind']
  /** 保存默认应用名称 */
  name: string
  /** 持有翻译后的应用名称 */
  name_i18n: Record<string, string>
  /** 保存默认应用描述 */
  description: string
  /** 包含翻译后的应用描述 */
  description_i18n: Record<string, string>
  /** 保存登录回调地址，每行一个 */
  redirects: string
  /** 保存注销返回地址，每行一个 */
  logoutRedirects: string
  /** 保存登录和授权同意页面上显示的演示内容 */
  branding: ApplicationBranding & { display_name_i18n: Record<string, string> }
  /** 保存应用程序自身的消息路由和模板 */
  messaging: ApplicationMessaging
  /** 列出应用可以请求的权限范围 */
  allowed_scopes: string[]
  /** 设置访问令牌的有效期，单位为秒 */
  access_token_seconds: number
  /** 设置身份令牌的寿命（以秒为单位） */
  id_token_seconds: number
  /** 设置刷新令牌的绝对生命周期（以天为单位） */
  refresh_token_days: number
  /** 设置最大身份验证时长（以秒为单位），为零表示无限制 */
  max_session_age_seconds: number
  /** 允许一个机密应用省略代码凭证 */
  allow_without_pkce: boolean
  /** 该应用需要两步验证 */
  require_mfa: boolean
  /** 允许无需浏览器即可通过设备登录 */
  allow_device_authorization: boolean
  /** 允许管理员以普通用户身份使用此应用 */
  allow_impersonation: boolean
  /** 保存浏览器注销通知地址 */
  frontchannel_logout_uri: string
  /** 在浏览器注销通知中包含会话标识符 */
  frontchannel_logout_session_required: boolean
  /** 保存服务器注销通知地址 */
  backchannel_logout_uri: string
  /** 在服务器注销通知中包含会话标识符 */
  backchannel_logout_session_required: boolean
  /** 阻止应用对用户进行签名 */
  disabled: boolean
}

/** 列出应用程序可以被允许请求的每一个作用域，按显示顺序排列 */
export const applicationScopes = [
  'openid',
  'profile',
  'email',
  'phone',
  'address',
  'offline_access',
] as const

const setFields = ['redirect_uris', 'post_logout_redirect_uris', 'allowed_scopes']
const presentationFields = [
  'name',
  'name_i18n',
  'description',
  'description_i18n',
  'branding',
  'messaging',
]
const securityFields = [
  'access_token_seconds',
  'id_token_seconds',
  'refresh_token_days',
  'max_session_age_seconds',
  'allow_without_pkce',
  'require_mfa',
  'allow_device_authorization',
  'allow_impersonation',
]

/** 返回使用实例路由和模板的消息设置 */
function inheritedMessaging(): ApplicationMessaging {
  return { routes: { email: {}, sms: {} }, code_mail_templates: null, sms_templates: null }
}

/** 复制存储的消息设置，并提供路由组，这些可能是旧记录所缺失的 */
function messagingDraft(stored?: ApplicationMessaging): ApplicationMessaging {
  const messaging = stored ? (JSON.parse(JSON.stringify(stored)) as ApplicationMessaging) : null
  return {
    ...inheritedMessaging(),
    ...messaging,
    routes: messaging?.routes ?? inheritedMessaging().routes,
  }
}

/** 当应用没有覆盖令牌生命周期时，应用将使用实例默认值 */
function tokenLifetime(value: number | undefined, fallback: number): number {
  if (value) return value
  return fallback
}

/** 构建存储应用程序的可编辑草稿，如果没有提供新应用程序，则创建新的 */
export function applicationDraft(application?: Partial<Application>): ApplicationDraft {
  return {
    application_type: application?.application_type || 'spa',
    kind: application?.kind || 'public',
    name: application?.name || '',
    name_i18n: { ...application?.name_i18n },
    description: application?.description || '',
    description_i18n: { ...application?.description_i18n },
    redirects: application?.redirect_uris?.join('\n') || '',
    logoutRedirects: application?.post_logout_redirect_uris?.join('\n') || '',

    // 演示和消息
    branding: {
      display_name: '',
      logo_url: '',
      dark_logo_url: '',
      terms_url: '',
      privacy_url: '',
      ...application?.branding,
      display_name_i18n: { ...application?.branding?.display_name_i18n },
    },
    messaging: messagingDraft(application?.messaging),

    // 作用域、生命周期和登录策略
    allowed_scopes: application?.allowed_scopes
      ? [...application.allowed_scopes]
      : [...applicationScopes],
    access_token_seconds: tokenLifetime(application?.access_token_seconds, 600),
    id_token_seconds: tokenLifetime(application?.id_token_seconds, 600),
    refresh_token_days: tokenLifetime(application?.refresh_token_days, 30),
    max_session_age_seconds: application?.max_session_age_seconds ?? 0,
    allow_without_pkce: application?.allow_without_pkce ?? false,
    require_mfa: application?.require_mfa ?? false,
    allow_device_authorization: application?.allow_device_authorization ?? false,
    allow_impersonation: application?.allow_impersonation ?? false,

    // 注销通知和可用性
    frontchannel_logout_uri: application?.frontchannel_logout_uri || '',
    frontchannel_logout_session_required:
      application?.frontchannel_logout_session_required ?? false,
    backchannel_logout_uri: application?.backchannel_logout_uri || '',
    backchannel_logout_session_required: application?.backchannel_logout_session_required ?? false,
    disabled: application?.disabled ?? false,
  }
}

/** 将编辑过的地址分割成非空行 */
function addressLines(text: string) {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
}

/** 将草案表示为应用程序所提交的设置 */
export function applicationInput(draft: ApplicationDraft): Omit<
  ApplicationDraft,
  'redirects' | 'logoutRedirects'
> & {
  redirect_uris: string[]
  post_logout_redirect_uris: string[]
} {
  // 将表单中的多行回调地址拆成列表，并按客户端类型和退出端点生成适用的协议选项
  const { redirects, logoutRedirects, ...settings } = draft
  return {
    ...settings,
    allow_device_authorization: draft.kind === 'public' && draft.allow_device_authorization,
    redirect_uris: addressLines(redirects),
    post_logout_redirect_uris: addressLines(logoutRedirects),
    frontchannel_logout_session_required:
      !!draft.frontchannel_logout_uri && draft.frontchannel_logout_session_required,
    backchannel_logout_session_required:
      !!draft.backchannel_logout_uri && draft.backchannel_logout_session_required,
  } satisfies ApplicationInput
}

/** 按可比较的形式序列化设置，忽略集合成员的排列顺序 */
function comparable(key: string, value: unknown) {
  return JSON.stringify(
    setFields.includes(key) &&
      Array.isArray(value) &&
      value.every((item: unknown): item is string => typeof item === 'string')
      ? [...value].sort()
      : value,
  )
}

/** 选择与保存的应用不同的设置 */
export function applicationPatch(
  saved: ApplicationUpdateInput,
  current: ApplicationUpdateInput,
): ApplicationUpdateInput {
  const stored = saved as Record<string, unknown>
  return Object.fromEntries(
    Object.entries(current).filter(
      ([key, value]) =>
        key !== 'mini_program' && comparable(key, value) !== comparable(key, stored[key]),
    ),
  )
}

/** 重放本地集合中的添加和删除操作，基于最新已注册的值 */
export function mergeApplicationSet(saved: string[], edited: string[], latest: string[]): string[] {
  const retained = latest.filter((item) => !saved.includes(item) || edited.includes(item))
  return [...new Set([...retained, ...edited.filter((item) => !saved.includes(item))])]
}

/** 报告更改是否影响登录或令牌策略，并因此撤销已发放的令牌 */
export function changesAuthority(patch: ApplicationUpdateInput): boolean {
  return Object.keys(patch).some((key) => !presentationFields.includes(key))
}

/** 设置包含该选项的编辑器部分 */
export function applicationSection(field: string): ApplicationSection {
  if (field.startsWith('branding.')) return 'branding'
  if (field.startsWith('messaging.')) return 'messaging'
  if (field === 'allowed_scopes') return 'permissions'
  if (field.startsWith('frontchannel_') || field.startsWith('backchannel_')) return 'logout'
  return securityFields.includes(field) ? 'security' : 'settings'
}

/** 如果某个应用类别有小程序平台，则为其命名 */
export function miniProgramPlatform(type: string | undefined): 'wechat' | 'alipay' | null {
  if (type === 'wechat_mini') return 'wechat' as const
  return type === 'alipay_mini' ? ('alipay' as const) : null
}
