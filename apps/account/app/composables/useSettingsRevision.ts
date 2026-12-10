import { ApiError, type InstanceSettings } from '@cerunite/sdk/api'

/** 将编辑的实例设置与设置页面草稿关联起来 */
export interface SettingsDraft<Draft> {
  /** 阅读当前草稿 */
  capture: () => Draft
  /** 读取最后一次加载或保存的草稿版本 */
  saved: () => Draft | undefined
  /** 将显示的草稿记录为保存的基准 */
  reset: () => void
  /** 恢复可编辑字段，包括未完成的文本 */
  restore: (draft: Draft, entered: Draft) => void
  /** 将草稿转换为提交时使用的设置字段 */
  fields: (draft: Draft) => Partial<InstanceSettings>
  /** 在可编辑字段中显示保存的设置 */
  apply: (settings: InstanceSettings) => void
}

/** 描述了 useSettingsRevision 返回的状态和操作 */
interface SettingsRevisionState {
  revision: Ref<number>
  outdated: Ref<boolean>
  contested: Ref<string[]>
  load: (refresh?: boolean) => Promise<void>
  observe: (failure: unknown) => never
  rebase: () => Promise<void>
  summary: () => string
}

/** 跟踪页面编辑的设置修订情况，并恢复因过时而被拒绝的保存操作 */
export function useSettingsRevision<Draft extends object>(
  draft: SettingsDraft<Draft>,
): SettingsRevisionState {
  const { t } = useLocale()
  const instance = useInstanceSettings()
  const revision = ref(0)
  const outdated = ref(false)
  const contested = ref<string[]>([])

  /** 将保存的设置作为草稿的新基准进行显示 */
  function adopt(current: InstanceSettings) {
    draft.apply(current)
    revision.value = current.revision
    draft.reset()
    outdated.value = false
  }

  /** 加载保存的设置并保留在刷新过程中输入的编辑内容 */
  async function load(refresh = false) {
    const before = refresh && draft.saved() ? draft.capture() : undefined
    const latest = await instance.read(refresh)
    const entered = before && draft.capture()
    adopt(latest)

    // 比较请求发出和返回时的草稿，只把等待期间输入的字段合并到刚读回的设置中
    if (before && entered) {
      const edits = rebaseDraft(before, entered, draft.capture(), { nested: true })
      if (edits.kept.length) draft.restore(edits.merged, entered)
    }
    contested.value = []
  }

  /** 记录服务端报告的修订冲突，并将失败交回提交表单处理 */
  function observe(failure: unknown): never {
    if (failure instanceof ApiError && failure.errorKey === 'settings_changed') {
      instance.invalidate()
      outdated.value = true
    }
    throw failure
  }

  /** 加载最新的设置，并应用本次草案修改的字段 */
  async function rebase() {
    const baseline = draft.saved()

    // 绕过本地副本读取实例的最新设置，供修订号或草稿比较使用
    const latest = await instance.read(true)
    if (!baseline) {
      adopt(latest)
      return
    }

    // 比较原草稿、当前编辑和服务器最新设置，保留本地改动并列出双方都改过的字段
    const result = rebaseDraft(draft.fields(baseline), draft.fields(draft.capture()), latest, {
      nested: true,
    })
    adopt(latest)
    draft.apply(result.merged)
    contested.value = result.contested
  }

  /** 将草案转换为最新设置后的结果 */
  function summary() {
    return contested.value.length
      ? t('ui.settings_fields_changed_by_another_administrator', {
          0: contested.value.length,
          1: contested.value.join(', '),
        })
      : t('ui.the_latest_settings_are_loaded_and_your_changes_are_kept_2')
  }

  return { revision, outdated, contested, load, observe, rebase, summary }
}
