import type { PersonalToken } from '@cerunite/sdk/api'

/** 按需加载全量令牌并在基础数据发生变更后撤销过期结果 */
function useTokenSource() {
  const sdk = useCeruniteAPI('account')
  const inventory = usePagedQuery({
    filters: {},
    /** 服务端先列出有效令牌，最多 20 枚，均在默认的 25 条首页内 */
    read: (_filters, page, signal) =>
      sdk.call('getAccountPersonalTokens', { signal, query: { page } }),
  })
  const history = useLatestQuery<PersonalToken[]>([])
  const query = ref('')
  const statusFilter = ref<'all' | 'active' | 'inactive'>('all')
  const filtering = computed(() => !!query.value.trim() || statusFilter.value !== 'all')
  const acrossPages = computed(
    () => filtering.value && inventory.total.value > inventory.pageSize.value,
  )
  const activeCount = ref(0)

  /** 仅在完整读取成功后更新额度，翻到历史页时不重置为零 */
  function countActive(items: PersonalToken[]) {
    activeCount.value = items.filter((item) => item.usable).length
  }

  /** 每次刷新基础数据都使上次筛选使用的快照失效 */
  watch(
    inventory.result,
    (result) => {
      history.reset()
      if (result?.page === 1) countActive(result.items)
    },
    { flush: 'sync' },
  )

  watch(history.data, (items) => {
    if (history.loaded.value) countActive(items)
  })
  watch([acrossPages, inventory.result], ([needed]) => {
    if (!needed) {
      history.cancel()
      return
    }
    if (!history.loaded.value)
      void history.load((signal) =>
        collectPages<PersonalToken>(
          (page) => sdk.call('getAccountPersonalTokens', { signal, query: { page } }),
          signal,
        ),
      )
  })
  return { inventory, query, statusFilter, activeCount, filtering, history, acrossPages }
}

/** 先按名称和状态筛选完整集合，再按接口返回的每页数量分页 */
function tokenPages(source: ReturnType<typeof useTokenSource>) {
  const { inventory, query, statusFilter, filtering, history, acrossPages } = source
  const filteredPage = ref(1)
  watch([query, statusFilter], () => {
    filteredPage.value = 1
    if (!filtering.value && inventory.page.value !== 1) void inventory.restart()
  })

  const matches = computed(() => {
    const rows = acrossPages.value ? history.data.value : inventory.items.value
    const keyword = query.value.trim().toLowerCase()
    return rows.filter((item) => {
      if (statusFilter.value === 'active' && !item.usable) return false
      if (statusFilter.value === 'inactive' && item.usable) return false
      return item.name.toLowerCase().includes(keyword)
    })
  })

  const size = inventory.pageSize
  const total = computed(() => (filtering.value ? matches.value.length : inventory.total.value))
  const last = computed(() => Math.max(1, Math.ceil(total.value / (size.value || 1))))
  const page = computed(() =>
    filtering.value ? Math.min(filteredPage.value, last.value) : inventory.page.value,
  )
  const hasNext = computed(() => page.value < last.value)
  const filteredItems = computed(() => {
    if (!filtering.value) return inventory.items.value
    const start = (page.value - 1) * size.value
    return matches.value.slice(start, start + size.value)
  })

  /** 翻页时保留筛选条件，未筛选时由服务端提供目标页 */
  function turn(delta: number) {
    if (!filtering.value) {
      void inventory.turn(delta)
      return
    }
    filteredPage.value = Math.min(last.value, Math.max(1, page.value + delta))
  }

  return { filteredItems, total, page, hasNext, turn }
}

/** 令牌列表的翻页、筛选、额度和加载状态 */
interface TokenInventory extends ReturnType<typeof tokenPages> {
  inventory: ReturnType<typeof useTokenSource>['inventory']
  items: ComputedRef<PersonalToken[]>
  load: () => Promise<boolean>
  query: Ref<string>
  statusFilter: Ref<'all' | 'active' | 'inactive'>
  activeCount: Ref<number>
  loading: ComputedRef<boolean>
  loaded: ComputedRef<boolean>
  listError: ComputedRef<string>
  retry: () => Promise<boolean>
}

/** 普通浏览按页读取，首次跨页筛选时读取完整元数据并在本地复用 */
export function useTokenInventory(): TokenInventory {
  const source = useTokenSource()
  const { inventory, query, statusFilter, activeCount, history, acrossPages } = source

  /** 只重试失败的读取，避免把历史页错误误报成空列表 */
  function retry() {
    return inventory.error.value ? inventory.retry() : history.reload()
  }

  return {
    inventory,
    items: inventory.items,
    load: inventory.start,
    query,
    statusFilter,
    activeCount,
    ...tokenPages(source),
    retry,
    loading: computed(() => inventory.loading.value || history.loading.value),
    loaded: computed(() => inventory.loaded.value && (!acrossPages.value || history.loaded.value)),
    listError: computed(() => inventory.error.value || history.error.value),
  }
}
