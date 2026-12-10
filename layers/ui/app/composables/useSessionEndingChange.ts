/** 完成一个改变，该改变会终止账号的每个会话 */
export function useSessionEndingChange(): {
  finish: (message: string, request?: unknown) => Promise<void>
} {
  const toasts = useToasts()
  const route = useRoute()
  const renewal = useSessionRenewal()

  /** 宣布更改已完成，并以返回地址开启登录 */
  async function finish(message: string, request?: unknown) {
    toasts.show('success', message)
    try {
      await navigateTo(loginDestination(request, route.fullPath, false, route.query.ui_locales))
    } finally {
      renewal.forget('session')
    }
  }

  return { finish }
}
