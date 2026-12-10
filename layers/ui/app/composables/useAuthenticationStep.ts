import type { LoginResult } from '@cerunite/sdk/api'
import type { InjectionKey, Ref } from 'vue'

/** 继续带有接受步骤结果的身份验证流程 */
export type AuthenticationContinuation = (result: LoginResult) => Promise<void>

/** 统计一个认证页面的有效步骤数量 */
const activity: InjectionKey<Ref<number>> = Symbol('authentication-activity')

/** 在身份验证页面的各个步骤中共享一个活动状态 */
export function provideAuthenticationActivity(): Ref<number> {
  const running = ref(0)
  provide(activity, running)
  return running
}

/** 描述了 useAuthenticationStep 返回的状态和操作信息 */
interface AuthenticationStepState {
  busy: ComputedRef<boolean>
  working: Ref<boolean>
  error: Ref<string>
  success: Ref<string>
  run: (action: () => Promise<void>, focusRejected?: () => void) => Promise<void>
}

/** 提供一步的反馈，在页面的另一步骤执行时无法使用 */
export function useAuthenticationStep(): AuthenticationStepState {
  const feedback = useFeedback()
  const running = inject(activity, null) ?? ref(0)
  const busy = computed(() => running.value > 0)
  let occupying = false

  /** 不再将这一步骤视为已完成 */
  function release() {
    if (!occupying) return
    occupying = false
    running.value--
  }

  /** 执行一步操作，在提交被拒绝后将焦点返回到表单 */
  async function run(action: () => Promise<void>, focusRejected?: () => void) {
    if (busy.value) return
    occupying = true
    running.value++
    try {
      await feedback.run(action)
    } finally {
      release()
    }

    // 错误提示渲染完成后才移动焦点，用户可以从未通过的步骤继续
    if (focusRejected && feedback.error.value) {
      await nextTick()
      if (feedback.error.value) focusRejected()
    }
  }

  // 在页面执行过程中，如果步骤被放弃，则释放页面
  onScopeDispose(release)
  return { busy, working: feedback.busy, error: feedback.error, success: feedback.success, run }
}
