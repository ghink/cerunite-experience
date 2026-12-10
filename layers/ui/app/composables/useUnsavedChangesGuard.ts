/** 在离开路由或关闭浏览器页面时保护未保存的状态 */
export function useUnsavedChangesGuard(
  pending: () => boolean,
  message?: () => string,
): { leave: () => true | Promise<boolean> } {
  const { t } = useLocale()
  const { confirm } = useConfirmation()
  let listening = false

  /** 在放弃待处理的更改之前请求确认 */
  function leave() {
    if (!pending()) return true
    return confirm({
      title: t('ui.leave_this_page'),
      message: message?.() || t('ui.you_have_unsaved_changes_leave_this_page'),
      action: t('ui.discard_changes_and_leave'),
      danger: true,
    })
  }

  /** 在更改尚未处理的情况下发出浏览器警告 */
  function beforeUnload(event: BeforeUnloadEvent) {
    if (!pending()) return
    event.preventDefault()
    // eslint-disable-next-line @typescript-eslint/no-deprecated -- 旧版浏览器必须同时调用 preventDefault 并设置 returnValue 才显示离开提示
    event.returnValue = ''
  }

  onBeforeRouteLeave(leave)
  onBeforeRouteUpdate((to, from) => to.path === from.path || leave())
  onMounted(() => {
    window.addEventListener('beforeunload', beforeUnload)
    listening = true
  })
  onScopeDispose(() => {
    if (listening) window.removeEventListener('beforeunload', beforeUnload)
  })
  return { leave }
}
