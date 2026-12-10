import type { ApiQueries, ConnectorCatalogue } from '@cerunite/sdk/api'

/** 在当前的管理员会话中分享连接器目录页面和有限选择 */
export function useConnectorDirectory(): {
  read: (
    query: ApiQueries['getAdminConnectors'],
    platforms?: boolean,
    signal?: AbortSignal,
  ) => Promise<ConnectorCatalogue>
} {
  const sdk = useCeruniteAPI('admin')
  const resources = useResourceReads()

  /** 读取一个连接器页面，使用提供的过滤器和可选的平台作用域 */
  function read(query: ApiQueries['getAdminConnectors'], platforms = false, signal?: AbortSignal) {
    return resources.readPage(
      platforms ? 'platforms' : 'connectors',
      query,
      (filters, shared) =>
        sdk.call(platforms ? 'getAdminPlatforms' : 'getAdminConnectors', {
          query: filters,
          signal: shared,
        }),
      signal,
    )
  }

  return { read }
}
