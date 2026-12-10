import en from './en.json'
import chinese from './zh-CN.json'

/** 标识各语言界面共用的一条消息 */
export type MessageKey = keyof typeof chinese

const catalogues = {
  'zh-CN': { label: '简体中文', messages: chinese },
  en: { label: 'English', messages: en },
} satisfies Record<string, { label: string; messages: Record<MessageKey, string> }>

/** 标识一种可用的界面语言 */
export type Locale = keyof typeof catalogues

/** 定义用于替换消息占位符的参数 */
export type Parameters = Record<string, string | number | boolean | null | undefined>

/** 按显示顺序列出支持的界面语言 */
export const interfaceLanguages = (Object.keys(catalogues) as Locale[]).map((value) => ({
  value,
  label: catalogues[value].label,
}))

/** 按语言标签匹配可用的界面语言 */
export function normaliseLocale(value: unknown): Locale | null {
  if (typeof value !== 'string') return null
  const tag = value.toLowerCase()
  const exact = interfaceLanguages.find(({ value }) => value.toLowerCase() === tag)
  if (exact) return exact.value
  const base = tag.split('-', 1)[0]
  const family = interfaceLanguages.find(({ value }) => value.split('-', 1)[0] === base)
  return family?.value ?? null
}

/** 从语言偏好列表中选择支持的界面语言 */
export function preferredLocale(value: string | null): Locale | null {
  if (!value || value.length > 512) return null
  for (const tag of value.split(/\s+/)) {
    const locale = normaliseLocale(tag)
    if (locale) return locale
  }
  return null
}

/** 查找本地化消息，并在对应占位符处替换参数 */
export function translate(locale: Locale, key: MessageKey, params: Parameters = {}): string {
  const template = catalogues[locale].messages[key]
  return template.replace(/\{(\d+)\}/g, (match, key: string) =>
    Object.hasOwn(params, key) ? String(params[key] ?? '') : match,
  )
}
