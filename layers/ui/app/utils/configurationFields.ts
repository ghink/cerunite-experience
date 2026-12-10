/** 标识可编辑的本地配置控制项 */
export type ConfigurationControl = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement

/** 查找第一个无效的启用控件，无需让浏览器聚焦隐藏的标签页 */
export function invalidConfigurationControl(
  form: HTMLFormElement | null,
): ConfigurationControl | undefined {
  return Array.from(
    form?.querySelectorAll<ConfigurationControl>('input, select, textarea') ?? [],
  ).find((control) => control.willValidate && !control.validity.valid)
}

/** 解决已知的字段或包含编辑器问题，无需将响应数据插值到选择器中 */
export function configurationControl(
  form: HTMLFormElement | null,
  field: string,
): ConfigurationControl | null | undefined {
  const controls = Array.from(
    form?.querySelectorAll<ConfigurationControl>('[data-validation-field]') ?? [],
  )
  const exact = controls.find((control) => control.dataset.validationField === field)
  if (exact) return exact
  const nested = controls.find((control) =>
    control.dataset.validationField?.startsWith(field + '.'),
  )
  if (nested) return nested

  // 单字段和嵌套字段都未命中时，定位到所属设置组内可编辑的控件
  const groups = Array.from(form?.querySelectorAll<HTMLElement>('[data-validation-group]') ?? [])
  const group = groups.find((element) =>
    element.dataset.validationGroup?.split(' ').includes(field),
  )
  if (group?.matches('input, select, textarea')) return group as ConfigurationControl
  return group?.querySelector<ConfigurationControl>(
    'input:not(:disabled), select:not(:disabled), textarea:not(:disabled)',
  )
}

/** 添加可访问的字段反馈，并返回一个能够保留现有描述的清理结果 */
export function markConfigurationControl(
  control: ConfigurationControl,
  message: string,
  id: string,
): () => void {
  const described = control.getAttribute('aria-describedby')
  const invalid = control.getAttribute('aria-invalid')
  const feedback = control.ownerDocument.createElement('span')
  feedback.id = id
  feedback.className = 'mt-2 block text-sm text-error'
  feedback.setAttribute('role', 'alert')
  feedback.textContent = message
  control.insertAdjacentElement('afterend', feedback)
  control.setAttribute('aria-invalid', 'true')
  control.setAttribute('aria-describedby', [described, id].filter(Boolean).join(' '))
  control.focus()

  // 字段错误清除时恢复原有的辅助说明和无效状态，保留控件原先的无障碍信息
  return (): void => {
    feedback.remove()
    if (described === null) control.removeAttribute('aria-describedby')
    else control.setAttribute('aria-describedby', described)
    if (invalid === null) control.removeAttribute('aria-invalid')
    else control.setAttribute('aria-invalid', invalid)
  }
}
