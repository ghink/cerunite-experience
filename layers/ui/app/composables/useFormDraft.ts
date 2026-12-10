import { sameDraftValue } from '../utils/draftRebase.ts'

/** 独立于其反应字段复制可序列化表单的值 */
function copyDraft<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

/** 描述了 useFormDraft 返回的状态和操作 */
interface FormDraftState<T> {
  dirty: ComputedRef<boolean>
  capture: () => T
  saved: () => T | undefined
  reset: () => void
  accept: (submitted: T, apply: () => void) => boolean
  rebase: (stored: T, apply: () => void) => boolean
}

/** 比对可序列化表单与其最后一次接受或提交的快照 */
export function useFormDraft<T>(read: () => T): FormDraftState<T> {
  const baseline = shallowRef<T>()
  let active = true
  onScopeDispose(() => {
    active = false
    baseline.value = undefined
  })

  // 以保存时的副本为基准判断是否有未提交改动
  const current = computed(() => copyDraft(read()))
  const dirty = computed(
    () => baseline.value !== undefined && !sameDraftValue(baseline.value, current.value),
  )

  /** 捕获独立请求数据，但不保留反应对象 */
  function capture(): T {
    return copyDraft(current.value)
  }

  /** 读取最后一次被接受的形式的独立副本，用于部分更新 */
  function saved(): T | undefined {
    return baseline.value === undefined ? undefined : copyDraft(baseline.value)
  }

  /** 记录当前加载的表单作为保存的基准 */
  function reset() {
    if (active) baseline.value = current.value
  }

  /** 仅在没有后续输入需要替换的情况下应用保存的响应 */
  function accept(submitted: T, apply: () => void) {
    if (!active) return false
    const snapshot = copyDraft(submitted)
    const unchanged = sameDraftValue(current.value, snapshot)
    if (unchanged) apply()
    baseline.value = unchanged ? current.value : snapshot
    return unchanged
  }

  /** 记录更新的保存值，并在活动表单中应用所有保留的编辑内容 */
  function rebase(stored: T, apply: () => void) {
    if (!active) return false
    apply()
    baseline.value = copyDraft(stored)
    return true
  }

  return { dirty, capture, saved, reset, accept, rebase }
}
