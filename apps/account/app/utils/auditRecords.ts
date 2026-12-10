import type { AuditEvent, AuditEventGroup, AuditRecord, JSONValue } from '@cerunite/sdk/api'

/** 描述了审计记录中指定的主体及其操作者身份 */
export interface AuditActor {
  /** 指定主体类型 */
  kind: 'none' | 'user' | 'credential' | 'platform'
  /** 标识未加前缀、未标明类型的主体 */
  id: string
}

/** 描述了一个字段，该字段的值由被审计操作所改变 */
export interface AuditChange {
  /** 命名更改后的字段 */
  field: string
  /** 在行动之前保存值 */
  before: JSONValue | undefined
  /** 执行操作后的值 */
  after: JSONValue | undefined
}

/** 为审计日志的过滤器命名，在选中每条记录时，每个过滤器都是空的 */
export type AuditFilters = Record<
  'event' | 'user' | 'outcome' | 'client_id' | 'from' | 'to',
  string
>

/** 提供筛选器以选择每条记录 */
export function unfilteredAudit(): AuditFilters {
  return { event: '', user: '', outcome: '', client_id: '', from: '', to: '' }
}

/** 仅保留筛选列表的过滤器 */
export function auditSelection(filters: AuditFilters): Partial<AuditFilters> {
  const selected: Partial<AuditFilters> = {}
  for (const key of Object.keys(unfilteredAudit()) as (keyof AuditFilters)[])
    if (filters[key]) selected[key] = filters[key]
  return selected
}

/** 读取审计记录名称中的主体类型与标识符，并将其作为操作者 */
export function auditActor(actor: string): AuditActor {
  if (!actor) return { kind: 'none', id: '' }
  if (actor.startsWith('machine:')) return { kind: 'credential', id: actor.slice(8) }
  if (actor.startsWith('platform:')) return { kind: 'platform', id: actor.slice(9) }
  return { kind: 'user', id: actor }
}

/** 通过名称对目录中的事件进行索引 */
export function auditEventIndex(groups: AuditEventGroup[]): Map<string, AuditEvent> {
  return new Map(groups.flatMap((group) => group.events).map((event) => [event.event, event]))
}

/** 报告审计上下文的值是否包含命名成员 */
function isSnapshot(value: JSONValue | undefined): value is Record<string, JSONValue> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** 列出记录在执行某个操作前后快照之间的差异字段 */
export function auditChanges(details: AuditRecord['details']): AuditChange[] {
  const { before, after } = details
  if (!isSnapshot(before) || !isSnapshot(after)) return []
  const fields = [...new Set([...Object.keys(before), ...Object.keys(after)])].sort()
  return fields
    .filter((field) => JSON.stringify(before[field]) !== JSON.stringify(after[field]))
    .map((field) => ({ field, before: before[field], after: after[field] }))
}

/** 列出审计记录的上下文，不包括其快照，按名称顺序排列 */
export function auditContext(details: AuditRecord['details']): [string, JSONValue][] {
  return Object.entries(details)
    .filter(([key]) => key !== 'before' && key !== 'after')
    .sort(([left], [right]) => left.localeCompare(right))
}

/** 在现在之前的几个小时指定名称 */
export function instantHoursAgo(hours: number): string {
  return new Date(Date.now() - hours * 3_600_000).toISOString()
}

/** 将瞬时时间转换为本地日期和时间，输入的是包含日期和时间的文本 */
export function localDateTime(instant: string): string {
  const date = new Date(instant)
  if (!instant || Number.isNaN(date.getTime())) return ''
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
}

/** 将日期时间输入中的本地日期和时间文本转换为 Instant 对象 */
export function instantFromLocal(text: string): string {
  const date = new Date(text)
  return text && !Number.isNaN(date.getTime()) ? date.toISOString() : ''
}
