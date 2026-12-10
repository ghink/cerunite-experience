/** 验证管理员权限并恢复请求的管理页面 */
export default defineNuxtRouteMiddleware((to, from) =>
  useNavigationFailure().guard(to, from, async () => {
    const account = useAccount(to)
    const verifying = to.path.replace(/\/$/, '') === '/admin/verify'
    const admin = useAdmin(to)
    /** 即使管理员会话加载期间账号发生了变化，也会读取该账号 */
    const currentUID = () => account.user.value?.uid
    const previousUID = currentUID()

    // 普通账号和管理员会话分别读取，先确认账号仍有管理员身份，再判断是否需要二次验证
    const [accountRead, administratorRead] = await Promise.allSettled([
      account.refresh(),
      admin.refresh(),
    ])

    if (accountRead.status === 'rejected') throw accountRead.reason
    if (!account.user.value?.admin) {
      admin.clear()
      if (!account.user.value) return navigateTo(loginDestination(undefined, to.fullPath))
      return navigateTo('/')
    }
    if (administratorRead.status === 'rejected') throw administratorRead.reason

    // 账号切换导致管理员证据失效
    const uid = account.user.value.uid
    let session = administratorRead.value

    // 并发读取期间可能发生账号切换，重新确认管理会话属于当前账号
    if (previousUID && previousUID !== uid && session?.user?.uid !== uid) {
      session = await admin.refresh()
    }
    if (session?.user?.uid !== currentUID()) {
      admin.clear()
      session = null
    }

    if (verifying) {
      if (session) return navigateTo(safeReturnTarget(to.query.next, true), { replace: true })
      return
    }

    // 已经登录但缺少管理会话时先尝试提升权限，需要额外证明时再进入验证页
    if (!session) {
      try {
        await useCeruniteAPI(undefined, to).call('postAdminAuthElevate')
        session = await admin.refresh()
      } catch (e) {
        if (!(e instanceof ApiError) || e.status !== 403) throw e
      }
    }
    if (!session || session.user?.uid !== currentUID())
      return navigateTo({ path: '/admin/verify', query: { next: to.fullPath } })
  }),
)
