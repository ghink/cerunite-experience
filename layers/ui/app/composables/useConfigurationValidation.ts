import { ApiError } from '@cerunite/sdk/api'
import type { InjectionKey } from 'vue'
import {
  configurationControl,
  invalidConfigurationControl,
  markConfigurationControl,
} from '../utils/configurationFields'

/** 打开一个已注册的编辑器，其中包含被拒绝的配置字段 */
type ConfigurationReveal = (field: string) => void | Promise<void>
/** 在其组件的生命周期内注册一个嵌套编辑器 */
type RegisterConfigurationGroup = (
  prefix: () => string | undefined,
  reveal: ConfigurationReveal,
) => () => void
/** 与包含的配置表单共享嵌套编辑导航功能 */
const configurationGroups: InjectionKey<RegisterConfigurationGroup> = Symbol('configuration-groups')

/** 注册可选的嵌套编辑器，只验证与其相关的表单 */
export function useConfigurationFieldGroup(
  prefix: () => string | undefined,
  reveal: ConfigurationReveal,
): void {
  const register = inject(configurationGroups, null)
  if (register) onScopeDispose(register(prefix, reveal))
}

/** 协调本地约束、类型错误以及当前草稿字段的反馈 */
export function useConfigurationValidation(
  read: () => string,
  reveal: ConfigurationReveal = () => undefined,
): {
  form: Ref<HTMLFormElement | null>
  clear: () => void
  execute: <T>(action: () => Promise<T>) => Promise<T>
} {
  const form = ref<HTMLFormElement | null>(null)
  const groups = new Map<() => string | undefined, ConfigurationReveal>()
  const id = 'configuration-error-' + useId()

  let clean: (() => void) | undefined
  let active = true
  let revision = 0
  provide(configurationGroups, (prefix, open) => {
    groups.set(prefix, open)
    return () => groups.delete(prefix)
  })
  onScopeDispose(() => {
    active = false
    clear()
  })

  /** 在再次编辑或提交之前，移除过时的字段反馈信息 */
  function clear() {
    revision++
    clean?.()
    clean = undefined
  }

  /** 在附加消息和移动焦点之前，揭示当前字段 */
  async function show(field: string, message: string, current: () => boolean) {
    await reveal(field)
    for (const [prefix, open] of groups) {
      const key = prefix()
      if (key && (field === key || field.startsWith(key + '.') || field.startsWith(key + '_i18n')))
        await open(field)
    }
    await nextTick()
    if (!active || !current()) return
    const control = configurationControl(form.value, field)
    if (control) clean = markConfigurationControl(control, message, id)
  }

  /** 验证并提交一个操作，同时忽略过期的或未挂载的响应字段 */
  async function execute<T>(action: () => Promise<T>): Promise<T> {
    clear()
    const attempt = revision

    // 先定位表单自身的无效控件，通过后才提交并处理服务端字段错误
    const invalid = invalidConfigurationControl(form.value)
    if (invalid) {
      await show(
        invalid.dataset.validationField || 'request',
        invalid.validationMessage,
        () => revision === attempt,
      )
      throw ErrConfigurationInvalid
    }

    let submitted = read()
    try {
      const pending = action()
      submitted = read()
      return await pending
    } catch (failure) {
      const field =
        failure instanceof ApiError
          ? failure.validation?.field
          : failure instanceof InterfaceError
            ? failure.field
            : undefined
      /** 验证此响应是否仍描述了正在提交的活跃草稿 */
      const current = () => revision === attempt && submitted === read()
      if (active && field && current()) await show(field, apiErrorMessage(failure), current)
      throw failure
    }
  }
  return { form, clear, execute }
}
