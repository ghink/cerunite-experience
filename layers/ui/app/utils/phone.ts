import codes from './calling-codes.json'

/** 列出来自 github.com/nyaruka/phonenumbers v1.8.1 的按地区划分的电话代码（基于 Google libphonenumber 元数据，Apache-2.0 许可） */
export const callingCodes = codes.flatMap(([region, dial]) =>
  region && dial ? [{ region, dial }] : [],
)

/** 设置使没有呼叫代码的文本成为国家电话号码所需的最少数字位数 */
export const shortestNationalNumber = 7

/** 检测包含仅由三位数字和电话号码分隔符组成的文本 */
export function phoneLike(value: string): boolean {
  return /^\+?[\d\s().-]+$/.test(value.trim()) && value.replace(/\D/g, '').length >= 3
}

/** 决定没有呼叫代码的文本是否为国家电话号码 */
export function nationalPhone(value: string, committed = false): boolean {
  const text = value.trim()
  if (!/^[\d\s().-]+$/.test(text)) return false
  const digits = text.replace(/\D/g, '').length
  return committed ? digits > 0 : digits >= shortestNationalNumber
}

/** 将国际号码拆分为其地区和国家数字 */
export function splitPhone(
  value: string,
  preferred = 'CN',
): { region: string; number: string } | undefined {
  const digits = value.replace(/\D/g, '')
  const matches = callingCodes
    .filter((c) => digits.startsWith(c.dial))
    .sort((a, b) => b.dial.length - a.dial.length)
  const match =
    matches.find((c) => c.region === preferred && c.dial === matches[0]?.dial) ?? matches[0]
  return match ? { region: match.region, number: digits.slice(match.dial.length) } : undefined
}
