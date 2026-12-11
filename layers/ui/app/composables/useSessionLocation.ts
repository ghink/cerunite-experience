import type { AdminSession } from '@cerunite/sdk/api'

/** 描述了来自共享 SDK 协议的会话位置 */
export type SessionLocation = NonNullable<AdminSession['location']>

/** 提供会话位置 */
export function useSessionLocation(): {
  locationName: (location: SessionLocation | null | undefined) => string
} {
  const { locale } = useLocale()
  /** 返回会话位置显示名称 */
  function locationName(location: SessionLocation | null | undefined) {
    return location?.names[locale.value]?.trim() || location?.names.en?.trim() || ''
  }
  return { locationName }
}
