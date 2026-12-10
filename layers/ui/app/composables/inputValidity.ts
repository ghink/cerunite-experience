import type { DirectiveBinding } from 'vue'

/** 允许每个 Unicode 代码点包含两个 UTF-16 单元，并验证实际的字符数量 */
export function codePointLimit(maximum: number): { maxlength: number; pattern: string } {
  return { maxlength: maximum * 2, pattern: `[\\s\\S]{0,${maximum}}` }
}

/** 匹配所有账号形式的账号 API 显示名称限制 */
export const displayNameLimit = codePointLimit(80)

/** 检查文本字段是否超过其最大编码 UTF-8 长度 */
export function exceedsByteLimit(value: string, limit: number): boolean {
  return value.length > limit || new TextEncoder().encode(value).byteLength > limit
}

/** 将字段的本地化约束应用于原生形式验证 */
export function applyInputValidity(
  element: HTMLInputElement | HTMLTextAreaElement,
  binding: DirectiveBinding<string>,
): void {
  element.setCustomValidity(binding.value)
}
