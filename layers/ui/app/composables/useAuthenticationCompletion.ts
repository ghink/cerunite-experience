/** 保留被接受的身份验证的目标和反馈 */
interface AcceptedAuthentication {
  request: unknown
  next: unknown
  locales?: unknown
  kind: 'session' | 'reset'
  busy: boolean
  error: string
}

/** 描述了 useAuthenticationCompletion 返回的状态和操作信息 */
interface AuthenticationCompletionState {
  completion: Ref<AcceptedAuthentication | null>
  finish: (
    request: unknown,
    next: unknown,
    kind?: AcceptedAuthentication['kind'],
    locales?: unknown,
  ) => Promise<void>
  resume: () => Promise<void>
  clear: () => void
}

/** 继续已接受的身份验证，无需重复凭据交换 */
export function useAuthenticationCompletion(
  audience: 'account' | 'admin' = 'account',
): AuthenticationCompletionState {
  const { refresh } = audience === 'admin' ? useAdmin() : useAccount()
  const { t } = useLocale()
  const completion = ref<AcceptedAuthentication | null>(null)

  /** 撤销该目标以及与之相关的所有会话数据 */
  function clear() {
    completion.value = null
  }
  onScopeDispose(clear)

  /** 重试已接受的会话读取或导航操作 */
  async function resume() {
    const target = completion.value
    if (!target || target.busy) return
    target.busy = true
    target.error = ''

    // 登录操作已获接受，接下来恢复会话或继续导航，重试从这个阶段接起
    try {
      if (target.kind === 'session') {
        const session = await refresh()
        if (completion.value !== target) return
        if (!session?.user)
          throw audience === 'admin' ? ErrAdminSessionMissing : ErrAccountSessionMissing
      }

      const navigation =
        target.kind === 'reset'
          ? await navigateTo(loginDestination(target.request, target.next, true, target.locales))
          : await navigateTo(
              audience === 'admin'
                ? safeReturnTarget(target.next, true)
                : authenticationDestination(target.request, target.next, target.locales),
              {
                replace: true,
              },
            )
      if (completion.value === target && (navigation === false || navigation instanceof Error))
        target.error = t('ui.that_page_cannot_be_opened_right_now')
    } catch (failure) {
      if (completion.value === target) target.error = apiErrorMessage(failure)
    } finally {
      target.busy = false
    }
  }

  /** 接受已完成的一步操作，并打开与该提交相关联的目标页面 */
  async function finish(
    request: unknown,
    next: unknown,
    kind: AcceptedAuthentication['kind'] = 'session',
    locales?: unknown,
  ) {
    completion.value ??= { request, next, locales, kind, busy: false, error: '' }
    await resume()
  }

  return { completion, finish, resume, clear }
}
