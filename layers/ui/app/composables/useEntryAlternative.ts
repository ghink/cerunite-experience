import { ApiError } from '@cerunite/sdk/api'

/** 建议适用于服务器报告为已注册或未知的联系人的入口页面 */
export function useEntryAlternative(): {
  page: Ref<'' | 'register' | 'login'>
  note: (failure: unknown) => void
  clear: () => void
} {
  const page = ref<'login' | 'register' | ''>('')

  /** 接受拒绝的提议 */
  function note(failure: unknown) {
    if (!(failure instanceof ApiError)) return
    if (failure.errorKey === 'verified_contact_exists') page.value = 'login'
    if (failure.errorKey === 'verified_contact_missing') page.value = 'register'
  }

  /** 撤回建议 */
  function clear() {
    page.value = ''
  }

  return { page, note, clear }
}
