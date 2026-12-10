import type { ConfirmationRequest } from '#imports'
import type { AdminUserEditor } from './useAdminUserEditor'

/** 描述了 useAdminUserMutation 返回的状态和操作 */
interface AdminUserMutationState extends FeedbackState {
  mutate: (
    decision: ConfirmationRequest,
    change: (uid: string) => Promise<unknown>,
    message: string,
    refreshInventory?: () => Promise<boolean>,
  ) => Promise<void>
}

/** 确认账号变更，并在发布成功后刷新其读取数据 */
export function useAdminUserMutation(editor: () => AdminUserEditor): AdminUserMutationState {
  // 将确认与实际写入分开，只有用户确认后才执行对应的修改
  const { mutate: confirmedMutation, ...feedback } = useConfirmedMutation()

  /** 对同一个账号应用已确认的更改，并刷新其受影响的视图 */
  async function mutate(
    decision: ConfirmationRequest,
    change: (uid: string) => Promise<unknown>,
    message: string,
    refreshInventory?: () => Promise<boolean>,
  ) {
    const target = editor()
    const uid = target.uid

    return confirmedMutation(decision, () => change(uid), {
      message,
      /** 在确认和重新认证过程中保留选定的账号 */
      current: () => editor() === target && target.uid === uid,
      /** 独立读取账号及相关的资源清单信息 */
      refresh: () => Promise.all([target.refresh(), refreshInventory?.()]),
    })
  }

  return { ...feedback, mutate }
}
