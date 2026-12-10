import type { AccountUser, ApiQueries } from '@cerunite/sdk/api'

/** 为支持过滤页面的管理员目录命名 */
type Catalogue = 'applications' | 'connectors' | 'platforms'

/** 接受目录端点支持的类型化过滤值 */
type CatalogueQuery = ApiQueries['getAdminClients' | 'getAdminConnectors' | 'getAdminPlatforms']

/** 标识一个管理员目录，普通页面可以共享该目录 */
type ResourceKey =
  Catalogue | `${Catalogue}:${string}` | 'instance-settings' | `mini-programs:${string}`

/** 记录共享请求、等待者数量和成功结果的复用期限 */
interface ResourceRead {
  answer: Promise<unknown>
  expiresAt: number
  readers: number
  controller: AbortController
}

/** 在 Nuxt 应用中共享管理员读取的数据 */
interface ResourceReads {
  administrator: string
  entries: Map<ResourceKey, ResourceRead>
}

const byApp = new WeakMap<object, ResourceReads>()
const freshness = 10_000

/** 等待一个共享结果，直到这个读取器被取消 */
async function waitForResource<T>(
  entry: ResourceRead,
  release: () => void,
  signal?: AbortSignal,
): Promise<T> {
  let stop: (() => void) | undefined
  entry.readers++
  try {
    const answer = entry.answer as Promise<T>
    if (!signal) return await answer
    const cancelled = new Promise<never>((_resolve, reject) => {
      stop = () => {
        reject(
          signal.reason instanceof Error
            ? signal.reason
            : new DOMException('Request cancelled', 'AbortError'),
        )
      }
      if (signal.aborted) stop()
      else signal.addEventListener('abort', stop, { once: true })
    })

    return await Promise.race([answer, cancelled])
  } finally {
    if (stop) signal?.removeEventListener('abort', stop)
    entry.readers--

    // 单个页面可以退出等待，只有最后一个等待者离开才取消仍在进行的共享请求
    if (!entry.readers && entry.expiresAt === Infinity) release()
  }
}

/** 描述了 useResourceReads 返回的状态和操作 */
interface ResourceReadsState {
  readPage: <Query extends CatalogueQuery, T>(
    catalogue: Catalogue,
    query: Query,
    receive: (filters: Query, signal?: AbortSignal) => Promise<T>,
    signal?: AbortSignal,
  ) => Promise<T>
  read: <T>(
    key: ResourceKey,
    receive: (signal?: AbortSignal) => Promise<T>,
    refresh?: boolean,
    signal?: AbortSignal,
  ) => Promise<T>
  invalidate: (key: ResourceKey) => void
}

/** 共享当前管理员读取的信息，并在接受更改后将其失效 */
export function useResourceReads(): ResourceReadsState {
  const app = useNuxtApp()
  const identity = useState<AccountUser | null>('admin-user', () => null)

  // 每个 Nuxt 应用单独保存读取记录，账号切换时由读取入口清空上一位管理员的缓存
  const state = byApp.get(app) ?? {
    administrator: '',
    entries: new Map<ResourceKey, ResourceRead>(),
  }
  byApp.set(app, state)
  const { entries } = state

  /** 返回当前管理员标识，账号切换时清空上一账号的缓存 */
  function currentAdministrator() {
    const administrator = identity.value?.uid || ''
    if (administrator !== state.administrator) {
      state.administrator = administrator
      entries.clear()
    }
    return administrator
  }

  /** 读取指定资源，优先合并正在进行的请求，再按刷新要求决定是否复用缓存 */
  async function read<T>(
    key: ResourceKey,
    receive: (signal?: AbortSignal) => Promise<T>,
    refresh = false,
    signal?: AbortSignal,
  ): Promise<T> {
    signal?.throwIfAborted()
    const administrator = currentAdministrator()
    if (!administrator) return receive(signal)
    const now = Date.now()

    // 成功结果在有效期内可复用，强制刷新也会等待同一资源正在进行的读取
    for (const [resource, entry] of entries) {
      if (entry.expiresAt <= now) entries.delete(resource)
    }
    const stored = entries.get(key)
    if (stored && (!refresh || stored.expiresAt === Infinity)) return join(stored)

    const controller = new AbortController()
    const answer = receive(controller.signal).then(accept, decline)
    const entry = { answer, expiresAt: Infinity, readers: 0, controller }
    entries.set(key, entry)
    return join(entry)

    /** 等待共享读取，在最后一个等待者离开时取消仍在进行的请求 */
    function join(reading: ResourceRead) {
      return waitForResource<T>(
        reading,
        () => {
          if (entries.get(key) === reading) entries.delete(key)
          reading.controller.abort()
        },
        signal,
      )
    }

    /** 检查读取结果是否仍属于原账号，资源已失效时改用当前请求 */
    function replacement(): Promise<T> | undefined {
      if (currentAdministrator() !== administrator) throw ErrQueryFailed
      return entries.get(key) === entry ? undefined : read(key, receive, false, controller.signal)
    }

    /** 缓存仍然有效的读取结果，并从成功时刻开始计算有效期 */
    function accept(value: T): T | Promise<T> {
      const current = replacement()
      if (current) return current
      entry.expiresAt = Date.now() + freshness
      return value
    }

    /** 读取失败时移除对应的请求，让下一次读取可以重试 */
    function decline(failure: unknown): Promise<T> {
      const current = replacement()
      if (current) return current
      entries.delete(key)
      throw failure
    }
  }

  /** 丢弃已更改资源的缓存读取数据 */
  function invalidate(key: ResourceKey) {
    currentAdministrator()
    entries.delete(key)
    if (key === 'applications') invalidatePages('applications:')
    if (key === 'connectors') invalidatePages('connectors:')
    if (key === 'platforms') {
      invalidatePages('platforms:')
      invalidatePages('mini-programs:')
    }
    if (key.startsWith('mini-programs:')) invalidatePages(`${key}:`)
  }

  /** 清空同一目录或平台下各分页的缓存 */
  function invalidatePages(prefix: string) {
    for (const resource of entries.keys()) {
      if (resource.startsWith(prefix)) entries.delete(resource)
    }
  }

  /** 根据目录和筛选条件共享同一页的读取结果 */
  function readPage<Query extends CatalogueQuery, T>(
    catalogue: Catalogue,
    query: Query,
    receive: (filters: Query, signal?: AbortSignal) => Promise<T>,
    signal?: AbortSignal,
  ) {
    const filters = { ...query }
    const fields = Object.entries(filters)
      .filter(([, value]) => value !== undefined)
      .sort(([left], [right]) => left.localeCompare(right, 'en'))
    return read(
      `${catalogue}:${JSON.stringify(fields)}`,
      (shared) => receive(filters, shared),
      false,
      signal,
    )
  }

  return { read, readPage, invalidate }
}
