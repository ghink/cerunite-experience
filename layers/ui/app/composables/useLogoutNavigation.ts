import type { LogoutResult } from '@cerunite/sdk/api'

/** 报告一个地址是否是该实例的注销完成页面，该页面包含一个票据 */
function completesLogout(address: string, base: string) {
  try {
    const url = new URL(address)
    const plain = !url.username && !url.password && !url.hash
    const ticket = url.searchParams.get('ticket') || ''

    return (
      url.origin === new URL(base).origin &&
      url.pathname === '/logout/complete' &&
      plain &&
      [...url.searchParams].length === 1 &&
      /^[A-Za-z0-9_-]{43}$/.test(ticket)
    )
  } catch {
    // 无法解析的地址不是完整页面
    return false
  }
}

/** 根据完成页面，服务器会指定一个注销路径，或者当没有指定路径时，会打开登录页面 */
export async function finishLogout(result?: LogoutResult): Promise<void> {
  const base = useRuntimeConfig().public.apiBase
  const destination = typeof result?.logout_url === 'string' ? result.logout_url : ''

  if (destination && completesLogout(destination, base)) {
    window.location.assign(new URL(destination).href)
    return
  }

  await navigateTo('/login')
}
