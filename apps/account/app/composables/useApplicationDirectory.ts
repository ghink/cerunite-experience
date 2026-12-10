import type { ApiQueries, ApplicationSummary, Page } from '@cerunite/sdk/api'

/** 读取目录和应用选择器所关联的有界应用页面 */
export function useApplicationDirectory(): {
  read: (
    query: ApiQueries['getAdminClients'],
    signal?: AbortSignal,
  ) => Promise<Page<ApplicationSummary>>
} {
  const sdk = useCeruniteAPI('admin')
  const resources = useResourceReads()

  /** 在具有相同应用过滤器的请求中共享一个应用页面 */
  function read(query: ApiQueries['getAdminClients'], signal?: AbortSignal) {
    return resources.readPage(
      'applications',
      query,
      (filters, shared) => sdk.call('getAdminClients', { query: filters, signal: shared }),
      signal,
    )
  }

  return { read }
}
