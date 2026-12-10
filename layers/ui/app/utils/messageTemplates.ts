import type { SMSTemplate } from '@cerunite/sdk/api'

/** 列出可以发送验证或安全消息的目的 */
export const messagePurposes = ['register', 'login', 'reset', 'contact', 'security'] as const

/** 指定一条消息可以发送的目的 */
export type MessagePurpose = (typeof messagePurposes)[number]

/** 按用途存储每种语言的短信模板 */
export type SmsTemplates = Record<string, Record<string, SMSTemplate>>

/** 保存每个模板的编辑后参数文本，按语言和用途分类 */
export interface ParameterDrafts {
  /** 将每个参数映射保存为 JSON 文本 */
  mappings: Record<string, string>
  /** 按逗号分隔的名称存储每个参数顺序 */
  orders: Record<string, string>
}

/** 为一项语言及用途的条目草案命名 */
export function templateKey(locale: string, purpose: string): string {
  return `${locale}.${purpose}`
}

/** 对保存的模板中缺失或为空的服务提供程序参数映射进行标准化处理 */
function storedParameters(
  value: SMSTemplate['parameters'] | null | undefined,
): SMSTemplate['parameters'] {
  return value ?? {}
}

/** 为新添加的语言的每个用途返回空模板 */
export function emptySmsTemplates(): Record<string, SMSTemplate> {
  return Object.fromEntries(
    messagePurposes.map((purpose) => [
      purpose,
      { template_id: '', sign_name: '', parameters: {}, parameter_order: [] },
    ]),
  )
}

/** 构建存储模板的可编辑参数文本 */
export function parameterDrafts(templates: SmsTemplates | null | undefined): ParameterDrafts {
  const drafts: ParameterDrafts = { mappings: {}, orders: {} }
  for (const [locale, group] of Object.entries(templates ?? {}))
    for (const [purpose, template] of Object.entries(group)) {
      const key = templateKey(locale, purpose)
      drafts.mappings[key] = JSON.stringify(storedParameters(template.parameters), null, 2)
      drafts.orders[key] = (template.parameter_order ?? []).join(', ')
    }
  return drafts
}

/** 将编辑过的参数映射解析为以参数名称为键的文本值 */
export function parseParameterMapping(
  text: string | undefined,
  field: string,
): Record<string, string> {
  let mapping: unknown
  try {
    mapping = JSON.parse(text?.trim() || '{}')
  } catch (cause) {
    throw ErrSMSMappingInvalid.withField(field).withCause(cause)
  }

  if (
    !mapping ||
    typeof mapping !== 'object' ||
    Array.isArray(mapping) ||
    Object.values(mapping).some((value) => typeof value !== 'string')
  )
    throw ErrSMSMappingInvalid.withField(field)
  return mapping as Record<string, string>
}

/** 将编辑后的参数顺序拆分为其名称 */
function parameterOrder(text: string) {
  return text
    .split(',')
    .map((name) => name.trim())
    .filter(Boolean)
}

/** 应用了一个模板的修改参数文本，同时保留了未修改的存储值 */
function templateWithParameters(
  template: SMSTemplate,
  drafts: ParameterDrafts,
  key: string,
  field: string,
): SMSTemplate {
  const mapping = drafts.mappings[key]
  const order = drafts.orders[key]
  return {
    ...template,
    parameters:
      mapping === undefined
        ? storedParameters(template.parameters)
        : parseParameterMapping(mapping, field),
    parameter_order: order === undefined ? (template.parameter_order ?? []) : parameterOrder(order),
  }
}

/** 返回一个包含已编辑参数文本的模板副本，输入保持不变 */
export function templatesWithParameters<T extends SmsTemplates | null | undefined>(
  templates: T,
  drafts: ParameterDrafts,
  prefix: string,
): T {
  if (!templates) return templates
  const resolved: SmsTemplates = {}
  for (const [locale, group] of Object.entries(templates)) {
    const edited: Record<string, SMSTemplate> = {}

    // 同一用途在不同语言下可以有各自的短信参数，按语言和用途定位对应草稿
    for (const [purpose, template] of Object.entries(group)) {
      const field = `${prefix}.${locale}.${purpose}.parameters`
      edited[purpose] = templateWithParameters(
        template,
        drafts,
        templateKey(locale, purpose),
        field,
      )
    }
    resolved[locale] = edited
  }
  return resolved as T
}
