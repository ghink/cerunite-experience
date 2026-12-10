/** 描述了 useOneTimeCredential 返回的状态和操作 */
interface OneTimeCredentialState {
  secret: Ref<string>
  pending: ComputedRef<boolean>
  issuing: Ref<boolean>
  issue: <T>(operation: () => Promise<T>) => Promise<T>
  issueAndCollect: <T>(
    operation: () => Promise<T>,
    select: (result: T) => string | undefined,
  ) => Promise<T | undefined>
  accept: (value: string) => boolean
  clear: () => void
}

/** 在收到确认或明确离开之前，保留新颁发的凭据 */
export function useOneTimeCredential(): OneTimeCredentialState {
  const { t } = useLocale()
  const { confirm } = useConfirmation()
  const secret = ref('')
  const issuing = ref(false)
  const pending = computed(() => !!secret.value)
  let active = true

  /** 从组件内存中清除已确认的凭据 */
  function clear() {
    secret.value = ''
  }

  /** 仅在所有者已挂载且没有未确认的值时接受凭据 */
  function accept(value: string) {
    if (!active || pending.value) return false
    secret.value = value
    return true
  }

  /** 跟踪凭据问题，直至其响应可用 */
  async function issue<T>(operation: () => Promise<T>) {
    issuing.value = true
    try {
      return await operation()
    } finally {
      issuing.value = false
    }
  }

  /** 发布凭据，在提交者仍然接受该凭据的情况下保持其有效性 */
  async function issueAndCollect<T>(
    operation: () => Promise<T>,
    select: (result: T) => string | undefined,
  ) {
    if (!active || issuing.value || pending.value) return
    return issue(async () => {
      const result = await operation()
      const value = select(result)
      if (value && accept(value)) return result
      return undefined
    })
  }

  /** 在离开未收集的凭据之前，需要明确确认 */
  function leave() {
    // 签发仍在进行或明文尚待确认保存时，离开页面都需要用户明确确认
    if (!pending.value && !issuing.value) return true
    return confirm({
      title: t('ui.leave_this_page'),
      message: issuing.value
        ? t('ui.a_credential_is_still_being_issued')
        : t('ui.this_credential_has_not_been_acknowledged_as_saved_leave_and'),
      action: t('ui.discard_and_leave'),
      danger: true,
    })
  }

  /** 在凭据收集等待期间，保持浏览器离开警告处于激活状态 */
  function beforeUnload(event: BeforeUnloadEvent) {
    if (!pending.value && !issuing.value) return
    event.preventDefault()
    // eslint-disable-next-line @typescript-eslint/no-deprecated -- 旧版浏览器必须同时调用 preventDefault 并设置 returnValue 才显示离开提示
    event.returnValue = ''
  }

  onBeforeRouteLeave(leave)
  onBeforeRouteUpdate((to, from) => to.path === from.path || leave())
  onMounted(() => {
    window.addEventListener('beforeunload', beforeUnload)
  })
  onScopeDispose(() => {
    active = false
    clear()
    window.removeEventListener('beforeunload', beforeUnload)
  })
  return { secret, pending, issuing, issue, issueAndCollect, accept, clear }
}
