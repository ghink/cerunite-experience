import {
  ApiError,
  type AccountUser,
  type LogoutResult,
  type SessionResult,
} from '@cerunite/sdk/api'
import type { RouteLocationNormalized } from 'vue-router'
import { finishLogout } from './useLogoutNavigation'

/** 为拥有会话及其未读取数据的浏览器受众命名 */
type SessionAudience = 'account' | 'admin'

/** 记录一个浏览器会话的受众的读取行为和最后接受的响应 */
interface SessionReads {
  generation: number
  pending?: Promise<SessionResult | null> | undefined
  accepted?: SessionResult | null
}

const sessionReads = new WeakMap<object, Partial<Record<SessionAudience, SessionReads>>>()

/** 区分会话结束和 CSRF 检查失败，只有会话结束才进入退出流程 */
function sessionEnded(failure: unknown, audience: SessionAudience) {
  if (!(failure instanceof ApiError)) return false
  return (
    failure.status === 401 ||
    failure.errorKey === 'authentication_required' ||
    (audience === 'admin' &&
      ['account_authentication_required', 'administrator_authentication_required'].includes(
        failure.errorCode || '',
      ))
  )
}

/** 共享会话状态以及所有受众在读取数据时的顺序 */
function useSessionReads(audience: SessionAudience) {
  // 按 Nuxt 应用和会话类型共享正在进行的读取，账号页和管理页各自维护状态
  const application = useNuxtApp()
  const byAudience = sessionReads.get(application) ?? {}
  sessionReads.set(application, byAudience)
  const reads = (byAudience[audience] ??= { generation: 0 })
  const user = useState<AccountUser | null>(`${audience}-user`, () => null)
  const csrf = useState<string>(
    audience === 'account' ? 'csrf-token' : 'admin-csrf-token',
    () => '',
  )

  /** 在会话证据被变更时，撤回待处理的读取操作 */
  function invalidate() {
    reads.generation++
    reads.pending = undefined
  }

  /** 将接受的身份和 CSRF 证据结合起来 */
  function publish(result: SessionResult | null) {
    reads.accepted = result
    user.value = result?.user ?? null
    csrf.value = result?.csrf_token ?? ''
  }

  /** 清理此受众并防止之前的读取内容恢复 */
  function clear() {
    invalidate()
    publish(null)
  }

  /** 接受来自重新验证后的新的 CSRF 令牌 */
  function acceptProof(token: string) {
    invalidate()
    csrf.value = token
  }

  /** 解决针对最新读取结果或当前会话的被取代的调用 */
  function latest() {
    return (
      reads.pending ??
      (user.value && { ...reads.accepted, user: user.value, csrf_token: csrf.value })
    )
  }

  /** 以独占权限开始一个会话，以发布其结果为目的 */
  function read(
    request: () => Promise<SessionResult | null>,
    accepted?: (current: AccountUser | null, previous: AccountUser | null) => void,
  ) {
    const generation = ++reads.generation
    const pending = receive(generation, request, accepted).finally(() => {
      if (reads.generation === generation) reads.pending = undefined
    })
    reads.pending = pending
    return pending
  }

  /** 应用当前的响应，并保留受众的失败策略 */
  async function receive(
    generation: number,
    request: () => Promise<SessionResult | null>,
    accepted?: (current: AccountUser | null, previous: AccountUser | null) => void,
  ) {
    let result: SessionResult | null
    try {
      result = await request()
    } catch (failure) {
      if (reads.generation !== generation) return latest()
      const ended =
        failure instanceof ApiError &&
        (failure.status === 401 || (audience === 'admin' && failure.status === 403))
      if (!ended) {
        if (audience === 'admin') publish(null)
        throw failure
      }
      result = null
    }

    if (reads.generation !== generation) return latest()
    const previous = user.value
    publish(result)
    accepted?.(user.value, previous)
    return result
  }

  return { user, csrf, read, clear, acceptProof }
}

/** 描述了 useAccount 返回的状态和操作信息 */
interface AccountState {
  user: Ref<AccountUser | null>
  csrf: Ref<string>
  refresh: () => Promise<SessionResult | null>
  clear: () => void
  acceptProof: (token: string) => void
  logout: () => Promise<void>
  completeLogout: (result?: LogoutResult) => Promise<void>
}

/** 提供账号会话状态和操作生命周期操作 */
export function useAccount(
  location?: Pick<RouteLocationNormalized, 'path' | 'query'>,
): AccountState {
  const { user, csrf, read, clear: clearAccount, acceptProof } = useSessionReads('account')
  const api = useCeruniteAPI('account', location)
  const admin = useAdmin(location)

  /** 在账号会话结束后，清除浏览器上的所有受众信息 */
  function clear() {
    clearAccount()
    admin.clear()
  }

  /** 使用调用者的语言和路由更新账号证据 */
  function refresh() {
    return read(() => api.call('getAuthSession'), alignAdministrator)
  }

  /** 在登录账号发生变化时，撤回管理员证据 */
  function alignAdministrator(current: AccountUser | null, previous: AccountUser | null) {
    const administrator = admin.user.value
    if (
      !current ||
      (previous && previous.uid !== current.uid) ||
      (administrator && administrator.uid !== current.uid)
    )
      admin.clear()
  }

  /** 清除已结束的会话，并前往已指定的注销目的地 */
  async function completeLogout(result?: LogoutResult) {
    clear()
    await finishLogout(result)
  }

  /** 终止账号会话并前往注销页面 */
  async function logout() {
    let result
    try {
      result = await api.call('postAuthLogout')
    } catch (failure) {
      if (!sessionEnded(failure, 'account')) throw failure
    }
    await completeLogout(result)
  }
  return { user, csrf, refresh, clear, acceptProof, logout, completeLogout }
}

/** 描述了 useAdmin 返回的状态和操作信息 */
interface AdminState {
  user: Ref<AccountUser | null>
  csrf: Ref<string>
  refresh: () => Promise<SessionResult | null>
  clear: () => void
  acceptProof: (token: string) => void
  leave: () => Promise<void>
}

/** 提供管理员会话状态和操作生命周期操作 */
export function useAdmin(location?: Pick<RouteLocationNormalized, 'path' | 'query'>): AdminState {
  const { user, csrf, read, clear, acceptProof } = useSessionReads('admin')
  const account = useState<AccountUser | null>('account-user', () => null)
  const api = useCeruniteAPI('admin', location)
  /** 刷新活动账号的管理员证据 */
  function refresh() {
    return read(async () => {
      const session = await api.call('getAdminAuthSession')
      return account.value && session.user?.uid !== account.value.uid ? null : session
    })
  }
  /** 终止管理员会话 */
  async function leave() {
    try {
      await api.call('postAdminAuthLogout')
    } catch (failure) {
      if (!sessionEnded(failure, 'admin')) throw failure
    }
    clear()
    await navigateTo('/')
  }
  return { user, csrf, refresh, clear, acceptProof, leave }
}
