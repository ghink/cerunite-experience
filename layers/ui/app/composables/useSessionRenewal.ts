import { ApiError, type ApiAudience } from '@cerunite/sdk/api'

/** 描述了 useSessionRenewal 返回的状态和操作 */
interface SessionRenewalState {
  passkey: (audience: ApiAudience) => Promise<boolean>
  elevate: (code: string) => Promise<boolean>
  restore: () => Promise<boolean>
  signIn: (uid: string, audience: ApiAudience) => Promise<boolean>
  ended: (uid: string, audience: ApiAudience) => Promise<'session' | 'administrator' | null>
  forget: (ended: 'administrator' | 'session') => void
  confirm: (uid: string, audience: ApiAudience) => Promise<void>
}

/** 为被身份验证中断的操作重新激活浏览器会话 */
export function useSessionRenewal(): SessionRenewalState {
  const account = useAccount()
  const admin = useAdmin()
  const sdk = useCeruniteAPI('account')
  const administrator = useCeruniteAPI('admin')

  /** 使用请求会话作用域中的通行密钥进行认证，并报告是否响应了提示 */
  async function passkey(audience: ApiAudience) {
    const begin = audience === 'admin' ? 'postAdminAuthPasskeyBegin' : 'postAuthPasskeyBegin'
    const finish = audience === 'admin' ? 'postAdminAuthPasskeyFinish' : 'postAuthPasskeyFinish'
    const body = await passkeyAssertion(await sdk.call(begin))
    if (!body) return false
    await sdk.call(finish, { body })
    return true
  }

  /** 使用新的第二因素代码恢复已过期的管理员会话 */
  async function elevate(code: string) {
    await sdk.call('postAdminAuthTotp', { body: { code } })
    return true
  }

  /** 从最近的账号验证中恢复管理员会话，此时服务器允许这样做 */
  async function restore() {
    try {
      await sdk.call('postAdminAuthElevate')
      return true
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 403) return false
      throw failure
    }
  }

  /** 使用相同的通行密钥再次登录同一账号，并恢复其管理员会话 */
  async function signIn(uid: string, audience: ApiAudience) {
    if (!(await passkey('account'))) return false

    // 先核对通行密钥登录的账号与原账号一致，再为管理操作恢复管理员会话
    await confirm(uid, 'account')
    if (audience === 'admin') await sdk.call('postAdminAuthElevate')
    return true
  }

  /** 读取有效会话对应的账号，保留已保存的会话状态 */
  async function sessionAccount(audience: ApiAudience) {
    try {
      const session =
        audience === 'admin'
          ? await administrator.call('getAdminAuthSession')
          : await sdk.call('getAuthSession')
      return session.user?.uid || ''
    } catch (failure) {
      if (failure instanceof ApiError && [401, 403].includes(failure.status)) return ''
      throw failure
    }
  }

  /** 报告哪个会话结束了，该账号启动了中断的操作 */
  async function ended(uid: string, audience: ApiAudience) {
    if ((await sessionAccount('account')) !== uid) return 'session' as const
    if (audience !== 'admin') return null
    return (await sessionAccount('admin')) === uid ? null : ('administrator' as const)
  }

  /** 清除已结束的会话存储状态 */
  function forget(ended: 'administrator' | 'session') {
    if (ended === 'session') account.clear()
    else admin.clear()
  }

  /** 刷新会话证据并拒绝意外的账号切换 */
  async function confirm(uid: string, audience: ApiAudience) {
    await account.refresh()
    if (!uid || account.user.value?.uid !== uid) throw ErrVerificationAccountChanged
    if (audience === 'admin') {
      const session = await admin.refresh()
      if (session?.user?.uid !== uid) throw ErrVerificationAccountChanged
    }
  }

  return { passkey, elevate, restore, signIn, ended, forget, confirm }
}
