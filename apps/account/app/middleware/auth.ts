/** 需要活跃账号会话才能访问请求页面 */
export default defineNuxtRouteMiddleware((to, from) => {
  const { user, refresh } = useAccount(to)
  return useNavigationFailure().guard(to, from, async () => {
    await refresh()
    if (!user.value)
      return navigateTo(loginDestination(to.query.request, to.fullPath, false, to.query.ui_locales))
  })
})
