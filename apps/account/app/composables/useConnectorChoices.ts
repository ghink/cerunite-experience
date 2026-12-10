import type { ConnectorCatalogue } from '@cerunite/sdk/api'
import type { ApiQueries, Connector } from '@cerunite/sdk/api'

/** 描述了 useConnectorChoices 返回的状态和操作 */
interface ConnectorChoicesState {
  catalogue: ReturnType<typeof usePagedQuery<{ q: string }, ConnectorCatalogue>>
  references: ReturnType<typeof useLatestQuery<Connector[]>>
  resolve: () => Promise<boolean>
  find: (id: string) => Connector | undefined
}

/** 将分页的连接器选项与独立解析的选定或显示的参考信息配对 */
export function useConnectorChoices(
  query: ApiQueries['getAdminConnectors'],
  selected: () => (string | null | undefined)[],
  active: () => boolean = () => true,
): ConnectorChoicesState {
  const directory = useConnectorDirectory()
  const catalogue = usePagedQuery({
    filters: { q: '' },
    preserveDraft: true,
    clampPage: true,
    /** 独立于所选标识符，读取一页选项 */
    read: ({ q }, page, signal) =>
      directory.read({ ...query, page, q: q.trim() || undefined }, false, signal),
  })
  const references = useLatestQuery<Connector[]>([])

  // 选中的连接器可能在其他分页，只补查当前页缺少的标识，并合并重复项
  const missing = computed(() => {
    const listed = new Set(catalogue.items.value.map(({ id }) => id))
    return [...new Set(selected().filter((id): id is string => !!id && !listed.has(id)))]
      .sort()
      .join(',')
  })

  /** 即使在选项属于其他页面的情况下，也能解决当前的引用问题 */
  function resolve() {
    if (!active() || !missing.value) {
      references.reset()
      return Promise.resolve(false)
    }
    const ids = missing.value
    return references.load(
      async (signal) => (await directory.read({ ids, page_size: 100 }, false, signal)).items,
    )
  }

  /** 从显示的选项或解析的引用中查找连接器名称 */
  function find(id: string) {
    return (
      catalogue.items.value.find((item) => item.id === id) ??
      references.data.value.find((item) => item.id === id)
    )
  }

  onMounted(() => watch(() => [active(), missing.value], resolve))
  return { catalogue, references, resolve, find }
}
