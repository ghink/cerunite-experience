/** 描述了服务器返回的一个过滤列表的页面内容 */
export interface PagedResult<Item> {
  /** 保存页面记录 */
  items: Item[]
  /** 检查有多少条记录与过滤器匹配 */
  total: number
  /** 报告服务器返回的页面，从一开始计数 */
  page: number
  /** 报告一整页包含多少条记录 */
  page_size: number
}

/** 配置一个过滤后的列表，逐页读取 */
export interface PagedQueryOptions<
  Filters extends Record<string, string>,
  Result extends PagedResult<unknown>,
> {
  /** 提供筛选所有内容的每个过滤器的值 */
  filters: Filters
  /** 为给定的过滤器读取一页内容 */
  read: (filters: Filters, page: number, signal: AbortSignal) => Promise<Result>
  /** 保留当前路由的地址中的过滤器和页面 */
  addressed?: boolean
  /** 在应用已完成的读取内容时保留草稿编辑 */
  preserveDraft?: boolean
  /** 在记录消失后返回到最后可见的页面，默认启用 */
  clampPage?: boolean
}

/** 为过滤器命名，并读取页面内容 */
interface ListPosition<Filters> {
  /** 持有读取时应用的过滤器 */
  filters: Filters
  /** 持有请求的页面，从一开始计数 */
  page: number
}

/** 限制只针对 API 分页范围进行定位和交互操作 */
const maximumPage = 100_000

/** 从地址文本中读取一个完整的正数页码，如果没有页码则读取第一页 */
function pageNumber(text: string | undefined) {
  const page = Number(text)
  return Number.isSafeInteger(page) && page > 0 && page <= maximumPage ? page : 1
}

/** 保持地址列表的位置与路由同步 */
function usePagedAddress<Filters extends Record<string, string>>(
  defaults: Filters,
  linked = false,
) {
  const address = linked ? useRouteQuery({ ...defaults, page: '1' }) : null
  let publishing: string | undefined
  let queued: ListPosition<Filters> | undefined

  /** 读取地址名称或第一个未过滤页面的列表位置 */
  function read(): ListPosition<Filters> {
    if (!address) return { filters: { ...defaults }, page: 1 }
    const { page, ...filters } = address.read()
    return { filters: filters as unknown as Filters, page: pageNumber(page) }
  }

  /** 依次更新列表地址，写入期间只保留最新一次导航 */
  async function write(position: ListPosition<Filters>) {
    if (!address) return

    // 当前地址尚未写完时记住最新位置，避免较早的写入把地址栏改回旧页
    if (publishing) {
      queued = position
      return
    }
    publishing = JSON.stringify(position)
    try {
      await address.write({ ...position.filters, page: String(position.page) })
    } finally {
      publishing = undefined
      const next = queued
      queued = undefined
      if (next) await write(next)
    }
  }

  /** 遵循其他导航的更改，并在离开时丢弃排队写入操作 */
  function followAddress(follow: (position: ListPosition<Filters>) => void) {
    if (!address) return
    onScopeDispose(() => {
      queued = undefined
    })

    /** 报告当前列表之外的地址更改 */
    function changed() {
      const position = read()
      if (publishing === JSON.stringify(position)) return
      queued = undefined
      follow(position)
    }
    watch(() => JSON.stringify(address.read()), changed, { flush: 'sync' })
  }

  return { read, write, followAddress }
}

/** 描述当前屏幕上列表的位置和总数 */
function pageSummary<Filters, Result extends PagedResult<unknown>>(
  data: Ref<ListPosition<Filters> & { result: Result | null }>,
) {
  const page = computed(() => data.value.page)
  const result = computed(() => data.value.result)
  const total = computed(() => result.value?.total ?? 0)
  const pageSize = computed(() => result.value?.page_size ?? 0)
  return {
    items: computed(() => (result.value?.items ?? []) as Result['items']),
    total,
    result,
    filters: computed(() => data.value.filters),
    page,
    pageSize,
    hasPrevious: computed(() => page.value > 1),
    hasNext: computed(() => page.value < maximumPage && page.value * pageSize.value < total.value),
  }
}

/** 将筛选器和页面控制绑定到当前显示的列表位置 */
function pageActions<Filters extends Record<string, string>>(
  draft: Filters,
  defaults: Filters,
  current: () => ListPosition<Filters>,
  show: (position: ListPosition<Filters>) => Promise<boolean>,
) {
  /** 应用了他们第一页上修改过的筛选条件 */
  function search() {
    return show({ filters: { ...draft }, page: 1 })
  }

  /** 将编辑后的过滤器恢复为默认设置，并读取第一页内容 */
  function clear() {
    Object.assign(draft, defaults)
    return search()
  }

  /** 移动显示的过滤器若干页 */
  function turn(delta: number) {
    const { filters, page } = current()
    return show({ filters, page: Math.min(maximumPage, Math.max(1, page + delta)) })
  }

  /** 再次读取当前显示的位置 */
  function refresh() {
    return show(current())
  }

  /** 再次从第一页读取显示的过滤器 */
  function restart() {
    return show({ filters: current().filters, page: 1 })
  }

  return { search, clear, turn, refresh, restart }
}

/** 仅在用户在读取过程中没有编辑过路由的加载过滤器的情况下应用路由的过滤器 */
function adoptAddressFilters<Filters extends Record<string, string>>(
  draft: Filters,
  original: Filters,
  next: Filters,
) {
  for (const key of Object.keys(next) as (keyof Filters)[]) {
    if (draft[key] === original[key]) draft[key] = next[key]
  }
}

/** 读取请求的位置或其最后可用的页面 */
async function readPage<
  Filters extends Record<string, string>,
  Result extends PagedResult<unknown>,
>(
  options: PagedQueryOptions<Filters, Result>,
  position: ListPosition<Filters>,
  signal: AbortSignal,
) {
  const result = await options.read(position.filters, position.page, signal)
  if (options.clampPage === false) return result

  // 删除记录或改变筛选可能让页码越界，按新的总数重读最后一页
  const last = Math.max(1, Math.ceil(result.total / result.page_size))
  return result.page > last && !signal.aborted
    ? options.read(position.filters, last, signal)
    : result
}

/** 描述了 usePagedQuery 返回的状态和操作 */
interface PagedQueryState<
  Filters extends Record<string, string>,
  Result extends PagedResult<unknown>,
> {
  retry: () => Promise<boolean>
  reset: () => void
  search: () => Promise<boolean>
  clear: () => Promise<boolean>
  turn: (delta: number) => Promise<boolean>
  refresh: () => Promise<boolean>
  restart: () => Promise<boolean>
  draft: Filters
  loading: Ref<boolean>
  loaded: Ref<boolean>
  error: Ref<string>
  start: () => Promise<boolean>
  items: ComputedRef<Result['items']>
  total: ComputedRef<number>
  result: ComputedRef<Result | null>
  filters: ComputedRef<Filters>
  page: ComputedRef<number>
  pageSize: ComputedRef<number>
  hasPrevious: ComputedRef<boolean>
  hasNext: ComputedRef<boolean>
}

/** 逐页读取过滤后的列表页面，并在成功读取后仅显示一次过滤结果或页面内容 */
export function usePagedQuery<
  Filters extends Record<string, string>,
  Result extends PagedResult<unknown>,
>(options: PagedQueryOptions<Filters, Result>): PagedQueryState<Filters, Result> {
  const address = usePagedAddress(options.filters, options.addressed)

  // 保持所示位置及其记录不变
  const origin = address.read()
  const view = useLatestQuery({
    result: null as Result | null,
    draftAtRouteChange: null as Filters | null,
    ...origin,
  })
  const draft = reactive({ ...origin.filters }) as Filters
  const summary = pageSummary(view.data)
  const { filters, page } = summary
  let requested = { position: origin, fromAddress: true }

  /** 读取一个位置，并在其带有过滤器和页面的情况下显示它 */
  function show(position: ListPosition<Filters>, fromAddress = false) {
    requested = { position, fromAddress }
    const draftAtRouteChange = options.preserveDraft && fromAddress ? { ...draft } : null
    return view.load(async (signal) => {
      const result = await readPage(options, position, signal)
      const shown = { filters: { ...position.filters }, page: result.page }
      return {
        result,
        draftAtRouteChange,
        ...shown,
      }
    })
  }

  /** 撤销显示的页面并取消任何待处理的读取操作 */
  function reset() {
    requested = { position: origin, fromAddress: true }
    Object.assign(draft, origin.filters)
    view.reset()
  }

  /** 获取当前显示记录的位置 */
  function current(): ListPosition<Filters> {
    return { filters: filters.value, page: page.value }
  }

  watch(view.data, publish)
  address.followAddress(follow)

  /** 保持筛选表单和地址与屏幕上的记录保持一致 */
  function publish(current: ListPosition<Filters> & { draftAtRouteChange: Filters | null }) {
    if (!options.preserveDraft) Object.assign(draft, current.filters)
    else if (current.draftAtRouteChange)
      adoptAddressFilters(draft, current.draftAtRouteChange, current.filters)
    return address.write({ filters: current.filters, page: current.page })
  }

  /** 遵循一个与此列表独立变化的地址 */
  function follow(position: ListPosition<Filters>) {
    if (!view.loaded.value || JSON.stringify(position) !== JSON.stringify(current())) {
      void show(position, true)
      return
    }

    requested = { position, fromAddress: true }
    view.cancel()
  }

  return {
    ...summary,
    draft,
    loading: view.loading,
    loaded: view.loaded,
    error: view.error,
    /** 读取地址名称的位置 */
    start: () => show(address.read(), true),
    ...pageActions(draft, options.filters, current, show),
    /** 重复上次请求的读取操作，该操作可能已失败 */
    retry: () => show(requested.position, requested.fromAddress),
    reset,
  }
}

/** 需要跨页筛选或确认批量操作时，按首次读取的总数收集记录并按标识去重 */
export async function collectPages<Item extends { id: string }>(
  read: (page: number) => Promise<PagedResult<Item>>,
  signal: AbortSignal,
): Promise<Item[]> {
  const first = await read(1)
  if (first.page_size <= 0) throw ErrQueryFailed
  const count = Math.ceil(first.total / first.page_size)
  const items = new Map(first.items.map((item) => [item.id, item]))

  // 所有页面成功后才交给调用者，不能把读取失败当成没有匹配项
  for (let page = 2; page <= count; page++) {
    signal.throwIfAborted()
    const next = await read(page)
    if (next.page !== page) throw ErrQueryFailed
    for (const item of next.items) items.set(item.id, item)
  }
  return Array.from(items.values())
}
