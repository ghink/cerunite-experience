/** 验证配置的微信启动页面或固定的支付宝授权端点 */
export function validPlatformAuthorisationLink(
  link: URL,
  platform: string,
  apiBase: string,
): boolean {
  if (link.username || link.password || link.hash) return false
  if (platform === 'alipay')
    return (
      link.protocol === 'https:' &&
      link.host === 'openauth.alipay.com' &&
      link.pathname === '/oauth2/appToAppAuth.htm'
    )
  if (platform !== 'wechat') return false
  const base = new URL(apiBase)

  // 微信跳转须匹配本实例的启动页，且查询串中只能带一个有效的 state 值
  return (
    ['http:', 'https:'].includes(link.protocol) &&
    link.origin === base.origin &&
    link.pathname === '/platforms/wechat/launch' &&
    [...link.searchParams].length === 1 &&
    /^[A-Za-z0-9_-]{43}$/.test(link.searchParams.get('state') || '')
  )
}
