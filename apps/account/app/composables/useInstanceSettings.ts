import type { InstanceSettings } from '@cerunite/sdk/api'
/** 在管理员和应用程序编辑器中共享实例设置 */
export function useInstanceSettings(): {
  read: (refresh?: boolean, signal?: AbortSignal) => Promise<InstanceSettings>
  invalidate: () => void
} {
  const sdk = useCeruniteAPI('admin')
  const resources = useResourceReads()

  /** 读取保存的设置，对于明确的刷新操作，会绕过已完成的缓存结果 */
  function read(refresh = false, signal?: AbortSignal) {
    return resources.read(
      'instance-settings',
      (sharedSignal) => sdk.call('getAdminSettings', { signal: sharedSignal }),
      refresh,
      signal,
    )
  }

  /** 在服务器接受或报告更新的版本时，丢弃已保存的设置 */
  function invalidate() {
    resources.invalidate('instance-settings')
  }

  return { read, invalidate }
}
