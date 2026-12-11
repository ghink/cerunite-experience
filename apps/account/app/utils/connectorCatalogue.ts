import type { Connector, ConnectorDriver, ConnectorField, JSONValue } from '@cerunite/sdk/api'

/** 列举一组展示的连接器功能 */
export type ConnectorCategory = 'all' | 'messaging' | 'security' | 'storage' | 'events'

/** 描述了一种连接器的绘制方式 */
export interface ConnectorAppearance {
  /** 当提供方没有徽标时显示的图标名称 */
  icon: string
  /** 为图标牌标注名称 */
  tone: 'blue' | 'green' | 'violet' | 'orange' | 'slate'
  /** 定位提供方标志 */
  logo?: string
}

const capabilityCategories: Record<string, ConnectorCategory> = {
  email: 'messaging',
  sms: 'messaging',
  captcha: 'security',
  breach: 'security',
  avatar: 'storage',
  webhook: 'events',
}

const appearances: Record<string, ConnectorAppearance> = {
  smtp: { icon: 'mail', tone: 'blue' },
  sms: { icon: 'phone', tone: 'violet' },
  sms_aliyun: { icon: 'phone', tone: 'blue', logo: '/connectors/aliyun-cloud.ico' },
  sms_qcloud: { icon: 'phone', tone: 'blue', logo: '/connectors/tencent-cos.ico' },
  sms_bce: { icon: 'phone', tone: 'blue', logo: '/connectors/baidu-cloud.ico' },
  sms_ucloud: { icon: 'phone', tone: 'blue', logo: '/connectors/ucloud.ico' },
  sms_volc: { icon: 'phone', tone: 'blue', logo: '/connectors/volcengine.png' },

  wechat: { icon: 'chat', tone: 'green', logo: '/connectors/wechat.ico' },
  alipay: { icon: 'user', tone: 'blue', logo: '/connectors/alipay.ico' },
  turnstile: { icon: 'shield', tone: 'orange', logo: '/connectors/cloudflare.ico' },
  geetest: { icon: 'fingerprint', tone: 'green', logo: '/connectors/geetest.ico' },
  hibp: { icon: 'lock', tone: 'violet', logo: '/connectors/hibp.svg' },

  local: { icon: 'devices', tone: 'slate' },
  s3: { icon: 'cloud', tone: 'orange', logo: '/connectors/amazon-s3.png' },
  cos: { icon: 'cloud', tone: 'blue', logo: '/connectors/tencent-cos.ico' },
  webhook: { icon: 'webhook', tone: 'violet' },
}

/** 返回连接器类型的绘制方式，对于未知类型的连接器，采用中性外观 */
export function connectorAppearance(kind: string): ConnectorAppearance {
  return appearances[kind] ?? { icon: 'grid', tone: 'slate' }
}

/** 报告某项能力是否属于所选类别 */
export function inConnectorCategory(capability: string, selected: string): boolean {
  return selected === 'all' || capabilityCategories[capability] === selected
}

/** 报告某个字段是否包含只读凭据 */
export function secretField(field: ConnectorField): boolean {
  return field.type.startsWith('secret')
}

/** 为新连接器返回字段提供的值 */
function initialValue(field: ConnectorField): JSONValue {
  if (field.default !== undefined) return JSON.parse(JSON.stringify(field.default)) as JSONValue
  if (field.type === 'boolean') return false
  if (field.type === 'events') return []
  return field.options?.[0] ?? ''
}

/** 构建存储的连接器的可编辑设置，或给定驱动程序的新连接器设置 */
export function connectorValues(
  driver: ConnectorDriver | undefined,
  stored?: Connector,
): Record<string, JSONValue> {
  const values: Record<string, JSONValue> = {}
  for (const field of driver?.fields ?? []) {
    if (secretField(field)) continue
    const saved =
      stored?.configuration[field.key] ??
      (stored && field.key === 'webhook_format' ? 'cerunite' : undefined)
    values[field.key] =
      saved === undefined ? initialValue(field) : (JSON.parse(JSON.stringify(saved)) as JSONValue)
  }
  return values
}

/** 将编辑过的设置作为连接器提交的配置 */
export function connectorConfiguration(
  driver: ConnectorDriver | undefined,
  values: Record<string, JSONValue>,
): Record<string, JSONValue> {
  const configuration: Record<string, JSONValue> = {}
  for (const field of driver?.fields ?? []) {
    const value = values[field.key]
    if (secretField(field) || value === '' || value === undefined || value === null) continue
    configuration[field.key] = field.type === 'number' ? Number(value) : value
  }
  return configuration
}

/** 再次列出更改目标设置所需的存储凭据 */
export function credentialsToResubmit(
  driver: ConnectorDriver | undefined,
  stored: Connector | null,
  values: Record<string, JSONValue>,
): string[] {
  if (!driver || !stored) return []
  const edited = connectorConfiguration(driver, values)
  const moved = driver.fields.some(
    (field) =>
      field.destination &&
      JSON.stringify(edited[field.key]) !== JSON.stringify(stored.configuration[field.key]),
  )

  // 传输目的地改变后，需要重新提交会发往新目的地的密钥，供管理员确认使用
  if (!moved) return []
  return driver.fields
    .filter((field) => field.transmitted && stored.configured_secrets.includes(field.key))
    .map((field) => field.key)
}

/** 根据事件名称中的前置部分对事件名称进行分组，保持原有的顺序 */
export function eventGroups(names: string[]): { group: string; events: string[] }[] {
  const groups = new Map<string, string[]>()
  for (const name of names) {
    const group = name.split('.', 1)[0] ?? name
    groups.set(group, [...(groups.get(group) ?? []), name])
  }
  return [...groups].map(([group, events]) => ({ group, events }))
}
