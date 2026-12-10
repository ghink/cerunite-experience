import type { ConfirmationRequest } from './useConfirmation'

/** 配置成功的反馈以及确认变更后受影响的读取操作 */
interface ConfirmedMutationOptions {
  /** 在刷新读取数据之前报告已发生的更改 */
  message?: string
  /** 在更改后读取受影响的视图 */
  refresh?: () => unknown
  /** 验证已确认的操作是否仍然属于其预定目标 */
  current?: () => boolean
}

/** 描述了 useConfirmedMutation 返回的状态和操作 */
interface ConfirmedMutationState extends FeedbackState {
  mutate: (
    decision: ConfirmationRequest,
    change: () => Promise<unknown>,
    options?: ConfirmedMutationOptions,
  ) => Promise<void>
}

/** 确认并依次对已挂载的视图进行一项更改 */
export function useConfirmedMutation(): ConfirmedMutationState {
  const feedback = useFeedback()
  const { confirm } = useConfirmation()
  let active = true
  let confirming = false
  onScopeDispose(() => {
    active = false
  })

  /** 在目标保持最新的情况下执行已确认的更改 */
  async function mutate(
    decision: ConfirmationRequest,
    change: () => Promise<unknown>,
    { message, refresh, current }: ConfirmedMutationOptions = {},
  ) {
    /** 验证视图是否仍然拥有此更改 */
    const applicable = () => active && (current?.() ?? true)
    if (confirming || feedback.busy.value || !applicable()) return
    confirming = true
    try {
      // 用户操作确认框期间可能已切换目标，开始写入和显示结果前都要核对当前视图
      if (!(await confirm(decision)) || !applicable()) return
      await feedback.run(async () => {
        if (!applicable()) return
        await change()

        // 写入返回时页面可能已经切换，成功提示和列表刷新仍属于发起操作的页面
        if (!applicable()) return
        if (message) feedback.success.value = message
        await refresh?.()
      })
    } finally {
      confirming = false
    }
  }

  return { ...feedback, mutate }
}
