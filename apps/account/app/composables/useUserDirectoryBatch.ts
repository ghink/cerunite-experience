import type { AdminUser } from '@cerunite/sdk/api'

/** 标识可以应用于多个普通账号的管理员操作 */
type DirectoryAction = 'disable' | 'restore' | 'password-link'

/** 描述了 useUserDirectoryBatch 返回的状态和操作 */
interface UserDirectoryBatchState extends FeedbackState {
  selected: Ref<string[]>
  selectable: (user: AdminUser) => boolean
  targets: (action: DirectoryAction) => AdminUser[]
  label: (action: DirectoryAction) => string
  execute: (action: DirectoryAction) => Promise<void>
}

/** 选择符合条件的可见账号，并独立应用已确认的更改 */
export function useUserDirectoryBatch(
  users: () => readonly AdminUser[],
  refresh: () => Promise<unknown>,
): UserDirectoryBatchState {
  const { t } = useLocale()
  const { user: administrator } = useAccount()
  const sdk = useCeruniteAPI('admin')
  const feedback = useFeedback()
  const { confirm } = useConfirmation()
  const selected = ref<string[]>([])
  let active = true
  onScopeDispose(() => {
    active = false
  })
  watch(users, (shown) => {
    const visible = new Set(shown.map(({ uid }) => uid))
    selected.value = selected.value.filter((uid) => visible.has(uid))
  })

  /** 验证是否可以选择普通账号进行目录操作 */
  function selectable(user: AdminUser) {
    return !user.admin && administrator.value?.uid !== user.uid
  }

  /** 验证选定的账号是否能够执行所提议的操作 */
  function applies(user: AdminUser, action: DirectoryAction) {
    if (!selectable(user)) return false
    if (action === 'disable') return !user.disabled
    if (action === 'restore') return user.disabled
    return !!user.email && !user.disabled
  }

  /** 返回支持所提议操作的可见选定账号 */
  function targets(action: DirectoryAction) {
    return users().filter((user) => selected.value.includes(user.uid) && applies(user, action))
  }

  /** 用界面语言描述每批次的操作 */
  function label(action: DirectoryAction) {
    return {
      disable: t('ui.disable_accounts'),
      restore: t('ui.restore_accounts'),
      'password-link': t('ui.send_reset_emails'),
    }[action]
  }

  /** 更新一个账号为存储的版本，或将其密码发送到电子邮件 */
  async function apply(user: AdminUser, action: DirectoryAction) {
    const params = { uid: user.uid }
    if (action === 'password-link') {
      await sdk.call('postAdminUsersByUidPasswordLink', { params })
      return
    }
    await sdk.call('patchAdminUsersByUid', {
      params,
      body: { disabled: action === 'disable', expected_updated_at: user.updated_at },
    })
  }

  /** 确认并运行一个批次，无需重放任何已接受的变更 */
  async function execute(action: DirectoryAction) {
    if (feedback.busy.value) return
    const accounts = targets(action)
    if (!accounts.length) return

    const title = label(action)
    const accepted = await confirm({
      title,
      message: t('ui.apply_this_action_to_0_selected_accounts', { 0: accounts.length }),
      action: title,
      danger: action === 'disable',
    })
    if (!active || !accepted) return

    // 保留已接受的账号，避免后续尝试中再次使用，并展示部分结果
    const changed = new Set<string>()
    await feedback.run(submit)

    /** 尝试每个选定的账号一次，并报告最终的总数 */
    async function submit() {
      let failed = 0
      let conflict = false
      for (const account of accounts) {
        if (!active) return
        if (changed.has(account.uid)) continue
        try {
          await apply(account, action)
          changed.add(account.uid)
        } catch (failure) {
          // 首个改动成功前可以要求重新认证，已有成功项时，记录剩余失败并报告本批结果
          if (!changed.size && canReauthenticate(failure)) throw failure
          if (failure instanceof ApiError && failure.errorCode === 'user_profile_changed')
            conflict = true
          failed++
        }
      }

      if (!active) return
      selected.value = selected.value.filter((uid) => !changed.has(uid))

      // 有成功项或账号版本冲突时重读列表，让管理员看到服务器上的当前状态
      if (changed.size || conflict) await refresh()
      const message = t('ui.batch_outcome_0_successful_1_failed', { 0: changed.size, 1: failed })
      if (conflict) feedback.error.value = message + ' ' + t('ui.review_changed_accounts')
      else if (failed) feedback.error.value = message
      else feedback.success.value = message
    }
  }

  /** 识别可能导致用户需要确认或续签会话的故障 */
  function canReauthenticate(failure: unknown) {
    return (
      authenticationRequired(failure) ||
      (failure instanceof ApiError &&
        ['reauthentication_required', 'passkey_reauthentication_required'].includes(
          failure.errorKey || '',
        ))
    )
  }

  return { ...feedback, selected, selectable, targets, label, execute }
}
