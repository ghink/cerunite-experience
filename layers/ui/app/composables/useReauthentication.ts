import {
  ApiError,
  apiOperationAudience,
  apiOperations,
  type AccountUser,
  type ApiAudience,
  type ApiOperation,
} from '@cerunite/sdk/api'

/** 在操作继续之前，需要完成哪些中断操作 */
type VerificationReason = 'recent' | 'administrator' | 'session'

/** 描述一项需要明确验证和重新执行的操作 */
interface PendingVerification {
  owner: symbol
  uid: string
  location: string
  audience: ApiAudience
  reason: VerificationReason
  passkeyOnly: boolean
  replay: boolean
  verified: boolean
  resume: () => Promise<void>
}

/** 在写操作开始时捕获账号和路由信息 */
interface VerificationContext {
  uid: string
  location: string
}

/** 选择操作允许控制器恢复哪些失败情况，以及如何继续操作 */
interface RecoveryOptions {
  /** 在验证后重复操作，除非设置为 false */
  replay?: boolean
  /** 将恢复限制在一个已结束的会话中，续订请求由调用者处理 */
  sessionOnly?: boolean
  /** 在原始读取被替换时撤销恢复 */
  signal?: AbortSignal
}

/** 报告给定账号的哪个会话已经结束，如果有的话 */
type SessionProbe = (uid: string, audience: ApiAudience) => Promise<VerificationReason | null>

/** 保存一个应用的待处理操作、会话探针以及已注销的账号 */
interface VerificationRecord {
  pending: ReturnType<typeof shallowRef<PendingVerification | null>>
  probe?: SessionProbe | undefined
  signedOut: string
}

const recordByApp = new WeakMap<object, VerificationRecord>()
const renewalKeys = ['reauthentication_required', 'passkey_reauthentication_required']

/** 报告是否由于浏览器会话缺失或结束而导致失败 */
export function authenticationRequired(failure: unknown): failure is ApiError {
  if (!(failure instanceof ApiError)) return false
  if (failure.errorKey) return failure.errorKey === 'authentication_required'

  // 一个没有稳定故障代码的服务器仅通过状态来报告会话结束
  return failure.status === 401 && !failure.errorCode
}

/** 选择失败的 SDK 操作所使用的会话 */
function failureAudience(failure: ApiError): ApiAudience | undefined {
  const { operation, resourceID } = failure.context
  if (operation === 'api.call' && resourceID && Object.hasOwn(apiOperations, resourceID)) {
    return apiOperationAudience(resourceID as ApiOperation)
  }
  return undefined
}

/** 返回当前 Nuxt 应用程序的验证记录 */
function verificationRecord() {
  const app = useNuxtApp()
  let record = recordByApp.get(app)
  if (!record) {
    record = { pending: shallowRef<PendingVerification | null>(null), signedOut: '' }
    recordByApp.set(app, record)
  }
  return record
}

/** 描述了 useReauthentication 返回的状态和操作信息 */
interface ReauthenticationState {
  pending: ShallowRef<PendingVerification | null | undefined>
  request: (
    failure: unknown,
    owner: symbol,
    resume: () => Promise<void>,
    expected?: VerificationContext,
    options?: RecoveryOptions,
  ) => Promise<boolean>
  clear: (owner?: symbol) => void
  abandon: () => PendingVerification | null
  verified: (operation: PendingVerification) => Promise<void>
  resume: () => Promise<void>
  context: () => VerificationContext
  attach: (probe: SessionProbe) => () => void
}

/** 在不离开已编辑的表单的情况下进行验证 */
export function useReauthentication(): ReauthenticationState {
  const shared = verificationRecord()
  const route = useRoute()
  const account = useState<AccountUser | null>('account-user', () => null)
  const state = shared.pending
  watch(
    () => route.fullPath || route.path,
    () => {
      shared.signedOut = ''
      clear()
    },
    { flush: 'sync' },
  )

  /** 当操作的所有者离开或用户取消时，清除该待处理操作 */
  function clear(owner?: symbol) {
    if (!owner || state.value?.owner === owner) state.value = null
  }

  /** 捕获当前操作的账号和导航上下文 */
  function context(): VerificationContext {
    return { uid: account.value?.uid || '', location: route.fullPath || route.path }
  }

  /** 注册用于确认被拒绝的会话已结束的会话检查 */
  function attach(probe: SessionProbe) {
    shared.probe = probe
    return () => {
      if (shared.probe === probe) shared.probe = undefined
    }
  }

  /** 检查当前页面是否仅对登录用户开放 */
  function protectedPage() {
    return [route.meta.middleware].flat().some((name) => name === 'auth' || name === 'admin')
  }

  /** 询问服务器，该账号的哪个会话在被拒绝的保护性调用后结束 */
  async function endedSession(uid: string, location: string, audience: ApiAudience) {
    if (!shared.probe || !uid || !protectedPage()) return null
    try {
      const reason = await shared.probe(uid, audience)
      return location === (route.fullPath || route.path) ? reason : null
    } catch {
      return null
    }
  }

  /** 报告是否有其他操作正在等待用户的验证 */
  function occupied(owner: symbol) {
    return !!state.value && state.value.owner !== owner
  }

  /** 能够识别因重新验证或恢复会话而可以解决的故障 */
  async function request(
    failure: unknown,
    owner: symbol,
    resume: () => Promise<void>,
    expected = context(),
    options: RecoveryOptions = {},
  ) {
    const current = context()
    if (expected.uid !== current.uid || expected.location !== current.location) return false
    if (!(failure instanceof ApiError) || occupied(owner) || options.signal?.aborted) return false
    const audience =
      failureAudience(failure) ?? (route.path.startsWith('/admin') ? 'admin' : 'account')
    const replay = options.replay !== false
    const operation = { owner, ...expected, audience, replay, verified: false, resume }

    // 稳定协议密钥会向当前会话请求最近的身份验证信息
    if (!options.sessionOnly && renewalKeys.includes(failure.errorKey || '')) {
      const passkeyOnly = failure.errorKey === 'passkey_reauthentication_required'
      state.value = { ...operation, reason: 'recent', passkeyOnly }
      return true
    }

    // 在页面再次请求之前，会先与服务器确认被拒绝的会话
    if (!authenticationRequired(failure)) return false
    const uid = expected.uid || shared.signedOut
    const reason = await endedSession(uid, expected.location, audience)
    if (!reason || occupied(owner) || options.signal?.aborted) return false
    state.value = { ...operation, uid, reason, passkeyOnly: false }
    return true
  }

  /** 取消待办操作，若原会话已结束且尚未恢复，则返回该操作 */
  function abandon() {
    const operation = state.value
    clear()
    if (!operation || operation.verified || operation.reason === 'recent') return null
    if (operation.reason === 'session') shared.signedOut = operation.uid
    return operation
  }

  /** 标记待处理操作已准备好恢复，或向用户返回一次性表单 */
  async function verified(operation: PendingVerification) {
    if (state.value !== operation) return
    shared.signedOut = ''
    if (operation.replay) {
      state.value = { ...operation, verified: true }
      return
    }
    clear()
    await operation.resume()
  }

  /** 在用户确认后，才继续已验证的操作 */
  async function resume() {
    const operation = state.value
    if (!operation?.verified) return
    clear()

    // 再次认证完成后核对原页面和账号，防止把待处理操作带到另一账号或页面
    if (
      operation.location !== (route.fullPath || route.path) ||
      operation.uid !== account.value?.uid
    )
      return
    await operation.resume()
  }

  return { pending: state, request, clear, abandon, verified, resume, context, attach }
}
