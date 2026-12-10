/** 列出那些永远不会作为返回目标的入口路由 */
const entryRoutes = ['/login', '/register', '/reset', '/link', '/admin/verify']

/** 检查一个值是否是一个没有主机、控制字符或空格字符的本地路径 */
function localPath(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.startsWith('/') &&
    !value.startsWith('//') &&
    // eslint-disable-next-line no-control-regex -- 该重定向契约排除了 ASCII 控制字符、空格和反斜杠
    !/[\\\u0000-\u0020]/.test(value)
  )
}

/** 验证返回目标是否与已注册的本地应用路由匹配 */
export function safeReturnTarget(value: unknown, admin = false): string {
  const fallback = admin ? '/admin' : '/'
  if (!localPath(value)) return fallback

  // 拒绝仅由页面提供的地址，对于不匹配的路由，以及入口路由
  const target = useRouter().resolve(value)
  const unregistered =
    !target.matched.length || target.matched.some((record) => record.meta.unmatched === true)
  const entry = target.matched.some((record) =>
    entryRoutes.includes((record.aliasOf?.path || record.path).replace(/\/+$/, '').toLowerCase()),
  )
  if (unregistered || entry) return fallback

  // 在管理区域内返回管理员信息
  const path = target.path.toLowerCase()
  if (admin && path !== '/admin' && !path.startsWith('/admin/')) return fallback
  return target.fullPath
}

/** 保留用于身份验证导航的请求处理程序和有效的有序内容语言 */
export function authorisationQuery(request?: unknown, locales?: unknown): Record<string, string> {
  const query: Record<string, string> = {}
  if (typeof request === 'string' && request) query.request = request
  if (typeof locales === 'string' && locales.length <= 512) {
    const tags = new Set<string>()
    for (const tag of locales.trim().split(/\s+/)) {
      try {
        // 按传入顺序规范化语言标签并去重，保留授权页面的语言偏好顺序
        for (const canonical of Intl.getCanonicalLocales(tag)) tags.add(canonical)
      } catch {
        continue
      }
    }
    if (tags.size) query.ui_locales = [...tags].join(' ')
  }
  return query
}

/** 构建保留待处理操作的登录位置 */
export function loginDestination(
  request?: unknown,
  next?: unknown,
  updated = false,
  locales?: unknown,
): { path: string; query: Record<string, string> } {
  const query = authorisationQuery(request, locales)
  if (typeof next === 'string' && next) query.next = safeReturnTarget(next)
  if (updated) query.updated = '1'
  return { path: '/login', query }
}

/** 返回登录后的待授权或已注册本地目的地信息 */
export function authenticationDestination(
  request?: unknown,
  next?: unknown,
  locales?: unknown,
): string | { path: string; query: Record<string, string> } {
  return typeof request === 'string' && request
    ? authorisationDestination(request, locales)
    : safeReturnTarget(next)
}

/** 返回支持的浏览器授权句柄或空值 */
export function authorisationRequest(value: unknown): string {
  return typeof value === 'string' && /^(?:device\.)?[A-Za-z0-9_-]{43}$/.test(value) ? value : ''
}

/** 为请求选择授权同意页面，并保留其内容语言 */
export function authorisationDestination(
  request: string,
  locales?: unknown,
): { path: '/device' | '/authorize'; query: Record<string, string> } {
  return {
    path: authorisationRequest(request).startsWith('device.') ? '/device' : '/authorize',
    query: authorisationQuery(request, locales),
  }
}

/** 构建待处理应用请求的浏览器拒绝地址 */
export function oidcDenialAddress(base: string, request: unknown, language: string): string {
  const id = authorisationRequest(request)
  if (!id || id.startsWith('device.')) return ''
  try {
    const origin = oidcNavigationAddress(base)
    const address = new URL('/oidc/deny', origin)
    address.searchParams.set('request', id)
    address.searchParams.set('ui_locales', language)
    return address.href
  } catch {
    return ''
  }
}

/** 验证一个绝对浏览器协议续传，其授权同意和拒绝规则与之前相同 */
export function oidcNavigationAddress(value: unknown): URL {
  if (
    typeof value !== 'string' ||
    !/^https?:\/\/[^/?#]/i.test(value) ||
    // eslint-disable-next-line no-control-regex -- 该重定向契约排除了 ASCII 控制字符、空格和反斜杠
    /[\\\u0000-\u0020]/.test(value)
  )
    throw ErrReturnTargetInvalid
  let address: URL
  try {
    address = new URL(value)
  } catch {
    throw ErrReturnTargetInvalid
  }

  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(address.hostname)
  if (
    address.username ||
    address.password ||
    (address.protocol !== 'https:' && !(loopback && address.protocol === 'http:'))
  )
    throw ErrReturnTargetInvalid
  return address
}

/** 在保留一个支持的待授权处理程序的同时，打开安全设置 */
export function securityDestination(
  request?: unknown,
  locales?: unknown,
): { path: string; query: Record<string, string> } {
  const pending = authorisationRequest(request)
  return { path: '/security', query: authorisationQuery(pending, locales) }
}
