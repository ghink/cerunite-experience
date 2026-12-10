import type { AuditEventGroup } from '@cerunite/sdk/api'
import { auditEventIndex } from '~/utils/auditRecords'

/** 描述了 useAuditEvents 返回的状态和操作信息 */
interface AuditEventsState {
  groups: ShallowRef<AuditEventGroup[]>
  loading: Ref<boolean>
  loaded: Ref<boolean>
  error: Ref<string>
  load: () => Promise<boolean>
  label: (event: string) => string
}

/** 读取接口语言中记录的审计事件名称的目录 */
export function useAuditEvents(): AuditEventsState {
  const sdk = useCeruniteAPI('admin')
  const { locale } = useLocale()
  const catalogue = useLatestQuery<AuditEventGroup[]>([])
  const index = computed(() => auditEventIndex(catalogue.data.value))

  /** 读取当前界面语言的目录信息 */
  function load() {
    return catalogue.load(
      async (signal) => (await sdk.call('getAdminAuditEvents', { signal })).groups,
    )
  }

  /** 命名一个事件，或在目录中未找到该事件时返回其标识符 */
  function label(event: string) {
    return index.value.get(event)?.label || event
  }

  // 名称遵循接口语言
  watch(locale, () => void load())

  return {
    groups: catalogue.data,
    loading: catalogue.loading,
    loaded: catalogue.loaded,
    error: catalogue.error,
    load,
    label,
  }
}
