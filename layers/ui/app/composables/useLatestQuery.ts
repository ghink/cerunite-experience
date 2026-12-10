import { ApiError } from '@cerunite/sdk/api'

/** 描述了 useLatestQuery 返回的状态和操作信息 */
interface LatestQueryState<T> {
  data: ShallowRef<T>
  loading: Ref<boolean>
  loaded: Ref<boolean>
  error: Ref<string>
  errorCode: Ref<string | undefined>
  load: (query: (signal: AbortSignal) => Promise<T>) => Promise<boolean>
  reload: () => Promise<boolean>
  cancel: () => void
  reset: () => void
}

/** 执行可替换的读取操作，并仅发布最新结果 */
export function useLatestQuery<T>(initial: T): LatestQueryState<T> {
  const data = shallowRef(initial)
  const loading = ref(false)
  const loaded = ref(false)
  const error = ref('')
  const errorCode = ref<string>()
  const verification = useReauthentication()
  const owner = Symbol('resource-read')
  let latest: ((signal: AbortSignal) => Promise<T>) | undefined
  let active: AbortController | undefined
  onScopeDispose(cancel)

  /** 在保留屏幕上已显示的结果的同时，撤销待处理的读取操作 */
  function cancel() {
    active?.abort()
    active = undefined
    verification.clear(owner)
    latest = undefined
    loading.value = false
    error.value = ''
    errorCode.value = undefined
  }

  /** 使待处理的读取操作失效并恢复资源的初始状态 */
  function reset() {
    cancel()
    data.value = initial
    loaded.value = false
  }

  /** 加载一个结果，不允许较旧的请求覆盖它，并报告该结果是否已被发布 */
  async function load(query: (signal: AbortSignal) => Promise<T>): Promise<boolean> {
    // 新查询开始时取消旧请求，并为新一轮加载创建独立的取消信号
    active?.abort()
    verification.clear(owner)
    const controller = new AbortController()
    const { signal } = controller
    const expected = verification.context()
    active = controller
    latest = query
    loading.value = true
    error.value = ''
    errorCode.value = undefined

    /** 在仍然拥有显示结果的情况下，重复此只读操作 */
    async function retry() {
      if (!signal.aborted) await load(query)
    }

    try {
      const result = await query(signal)
      if (signal.aborted) return false
      data.value = result
      loaded.value = true
      return true
    } catch (failure) {
      if (signal.aborted) return false
      errorCode.value = failure instanceof ApiError ? failure.errorCode : undefined
      error.value = apiErrorMessage(failure instanceof Error ? failure : ErrQueryFailed)
      await verification.request(failure, owner, retry, expected, { sessionOnly: true, signal })
      return false
    } finally {
      if (!signal.aborted) loading.value = false
    }
  }

  /** 重复上次请求的读取操作 */
  async function reload() {
    return latest ? load(latest) : false
  }

  return { data, loading, loaded, error, errorCode, load, reload, cancel, reset }
}
