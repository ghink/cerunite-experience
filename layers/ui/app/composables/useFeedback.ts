/** 选择在成功重新验证后该操作将继续的方式 */
export interface ActionRecovery {
  /** 让用户返回表单重新操作，防止重放已使用的一次性验证码 */
  returnToForm: () => void | Promise<void>
}

/** 在动作完成后提供消息及其当前结果 */
type SuccessMessage = string | (() => string)

/** 描述了 useFeedback 返回的状态和操作信息 */
export interface FeedbackState {
  /** 报告某个操作是否处于待处理状态 */
  busy: Ref<boolean>
  /** 保存失败操作的公共消息 */
  error: Ref<string>
  /** 确认已完成的操作 */
  success: Ref<string>
  /** 执行带有反馈和可选验证恢复的操作 */
  run: (
    action: () => Promise<void>,
    message?: SuccessMessage,
    recovery?: ActionRecovery,
  ) => Promise<void>
}

/** 为异步接口操作提供临时反馈 */
export function useFeedback(): FeedbackState {
  const { t } = useLocale()
  const busy = ref(false)
  const error = ref('')
  const success = ref('')
  const verification = useReauthentication()
  const owner = Symbol('interface-action')
  let active = true
  onScopeDispose(() => {
    active = false
    verification.clear(owner)
  })

  /** 在成功验证中断的操作后，执行后续步骤 */
  function continuation(
    action: () => Promise<void>,
    message: SuccessMessage,
    recovery?: ActionRecovery,
  ) {
    return async () => {
      if (recovery) await recovery.returnToForm()
      else await run(action, message)
    }
  }

  /** 执行一个操作并更新反馈信息 */
  async function run(
    action: () => Promise<void>,
    message: SuccessMessage = '',
    recovery?: ActionRecovery,
  ) {
    if (busy.value) return
    busy.value = true
    error.value = ''
    success.value = ''
    const context = verification.context()

    try {
      await action()
      if (active && message) success.value = typeof message === 'function' ? message() : message
    } catch (e) {
      if (!active) return
      const resume = continuation(action, message, recovery)
      const claimed = await verification.request(e, owner, resume, context, { replay: !recovery })
      // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- 在动作处于待处理状态时，拥有视图可以卸载
      if (!active) {
        verification.clear(owner)
        return
      }
      if (claimed) return

      error.value = e instanceof Error ? apiErrorMessage(e) : t('ui.action_failed_try_again')
    } finally {
      busy.value = false
    }
  }
  return { busy, error, success, run }
}
