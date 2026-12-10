import { ApiError, type AdminUserDetail } from '@cerunite/sdk/api'

/** 持有一个被管理的账号，以及其配置文件草稿和保存的基线 */
function useAdminUserProfileDraft(uid: () => string) {
  const sdk = useCeruniteAPI('admin')
  const account = useAccount()
  const selfRead = useLatestQuery<undefined>(undefined)
  const detail = ref<AdminUserDetail | null>(null)
  const profileVersion = ref('')
  const draft = ref(profileDraft())
  const competing = ref(false)
  const baseline = shallowRef(profileDraftFields())
  const formDraft = useFormDraft(() => draft.value)
  const self = computed(() => account.user.value?.uid === uid())
  let readSequence = 0

  /** 将存储的账号作为个人资料草稿的保存基准进行显示 */
  function adopt(stored: AdminUserDetail) {
    baseline.value = storedProfileFields(stored)
    profileVersion.value = stored.user.updated_at
    draft.value = profileDraft(baseline.value)
    formDraft.reset()
    competing.value = false
  }

  /** 在承诺的变更或离职之前，先阅读相关细节 */
  function invalidateReads() {
    readSequence++
  }
  onScopeDispose(invalidateReads)

  /** 返回带有所有权检查的快照，调用者在应用该检查之前应立即运行 */
  async function read(signal?: AbortSignal) {
    const target = uid()
    const sequence = ++readSequence
    /** 验证账号及其最新的读取或写入操作 */
    const current = () => !signal?.aborted && uid() === target && sequence === readSequence
    try {
      const stored = await sdk.call('getAdminUsersByUid', { params: { uid: target }, signal })
      return { stored, current }
    } catch (failure) {
      if (current()) throw failure
      return undefined
    }
  }

  /** 在不替换编辑过的个人资料或隐藏其他用户的个人资料更改的情况下更新账号 */
  async function load(preserveDraft = true, signal?: AbortSignal) {
    const snapshot = await read(signal)
    if (!snapshot?.current()) return
    const { stored } = snapshot
    detail.value = stored
    if (!preserveDraft || !formDraft.dirty.value) {
      adopt(stored)
      return
    }

    // 仅对个人资料字段之外的内容进行更改，才能使保存的草稿版本得到更新
    if (sameDraftValue(baseline.value, storedProfileFields(stored)))
      profileVersion.value = stored.user.updated_at
  }

  /** 在编辑该账号时，刷新已登录的账号 */
  function refreshSelf() {
    if (!self.value) return
    return selfRead.load(async () => {
      if (self.value) await account.refresh()
      return undefined
    })
  }

  const state = { detail, profileVersion, draft, competing, baseline, formDraft, self }
  return { ...state, sdk, adopt, read, load, invalidateReads, refreshSelf, selfRead }
}

/** 描述了保存和头像操作共享的个人资料草稿状态 */
type AdminUserProfileState = ReturnType<typeof useAdminUserProfileDraft>

/** 保存个人资料草稿，并恢复针对过时账号版本保存的数据 */
function useAdminUserProfileSaving(uid: () => string, state: AdminUserProfileState) {
  const { detail, profileVersion, draft, competing, baseline, formDraft } = state
  const contested = ref<string[]>([])

  /** 将捕获的草稿与预期版本进行比较，并接受存储的结果 */
  async function submit(target: string, version: string, submitted: AdminUserProfileDraft) {
    const fields = draftProfileFields(submitted)
    const body = {
      ...fields,
      contacts_verified: submitted.contacts_verified,
      expected_updated_at: version,
    }
    const saved = await state.sdk.call('patchAdminUsersByUid', { params: { uid: target }, body })
    if (uid() !== target || !detail.value || !formDraft.saved()) return false

    // 在请求过程中保持输入的同时，将基准值推进到存储的个人资料
    state.invalidateReads()
    detail.value = { ...detail.value, user: saved, custom_data: fields.custom_data }
    baseline.value = storedProfileFields(detail.value)
    profileVersion.value = saved.updated_at
    formDraft.accept(submitted, () => {
      draft.value = profileDraft(baseline.value)
    })
    void state.refreshSelf()
    return true
  }

  /** 报告是否因账号版本过时而拒绝保存 */
  function outdated(failure: unknown) {
    return failure instanceof ApiError && failure.errorCode === 'user_profile_changed'
  }

  /** 保存已更改的字段，并在提交的编辑内容没有竞争更改时重试一次 */
  async function save() {
    const target = uid()
    if (competing.value || detail.value?.user.uid !== target || !formDraft.dirty.value) return false
    const original = baseline.value

    // 保存这次提交的草稿副本，以便在请求返回后辨认用户随后输入的改动
    const submitted = formDraft.capture()
    const edited = draftProfileFields(submitted)

    if (sameDraftValue(original, edited)) {
      state.adopt(detail.value)
      return false
    }
    try {
      return await submit(target, profileVersion.value, submitted)
    } catch (failure) {
      if (!outdated(failure) || uid() !== target || !formDraft.saved()) throw failure
      const snapshot = await state.read()
      if (!snapshot?.current() || !formDraft.saved()) return false
      const { stored } = snapshot
      detail.value = stored
      // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- 完成后的读取可以与表单编辑或重置同时进行
      if (!formDraft.dirty.value) {
        state.adopt(stored)
        return false
      }

      // 将捕获的提交内容与最新个人资料进行比较，然后再采用其版本
      const result = rebaseProfileFields(original, edited, storedProfileFields(stored))
      if (result.contested.length || !sameDraftValue(submitted, formDraft.capture())) {
        competing.value = true
        throw failure
      }
      state.adopt(stored)
      if (sameDraftValue(result.merged, baseline.value)) return true
      draft.value = {
        ...profileDraft(result.merged),
        contacts_verified: submitted.contacts_verified,
      }
      try {
        return await submit(target, stored.user.updated_at, formDraft.capture())
      } catch (retryFailure) {
        if (outdated(retryFailure)) competing.value = true
        throw retryFailure
      }
    }
  }

  /** 加载最新的个人资料，并应用本次草案修改的字段 */
  async function rebase() {
    const snapshot = await state.read()
    if (!snapshot?.current() || !formDraft.saved()) return
    const { stored } = snapshot
    const result = rebaseProfileFields(
      baseline.value,
      draftProfileFields(formDraft.capture()),
      storedProfileFields(stored),
    )
    detail.value = stored

    // 以刚读到的账号资料作为新基线，再把本地编辑合回草稿，供管理员核对有冲突的字段
    state.adopt(stored)
    draft.value = profileDraft(result.merged)
    contested.value = result.contested
  }

  return { contested, save, rebase }
}

/** 修改托管账号的头像，使其与当前版本一致 */
function useAdminUserAvatar(uid: () => string, state: AdminUserProfileState) {
  const { detail, profileVersion } = state

  /** 当同一账号仍然被显示时，显示已更改的个人资料图片 */
  function changed(target: string, address: string, updatedAt: string) {
    if (uid() !== target || !detail.value) return
    state.invalidateReads()
    const user = { ...detail.value.user, avatar_url: address, updated_at: updatedAt }
    detail.value = { ...detail.value, user }
    profileVersion.value = updatedAt
    void state.refreshSelf()
  }

  /** 为账号存储新的头像图片 */
  async function uploadAvatar(file: Blob) {
    const target = uid()
    const result = await state.sdk.call('postAdminUsersByUidAvatar', {
      params: { uid: target },
      query: { expected_updated_at: profileVersion.value },
      body: file,
    })
    changed(target, result.avatar_url, result.updated_at)
  }

  /** 移除账号的头像图片 */
  async function removeAvatar() {
    const target = uid()
    const result = await state.sdk.call('deleteAdminUsersByUidAvatar', {
      params: { uid: target },
      query: { expected_updated_at: profileVersion.value },
    })
    changed(target, '', result.updated_at)
  }

  return { uploadAvatar, removeAvatar }
}

/** 加载一个托管账号，并根据启动草稿时的版本编辑其个人资料 */
export function useAdminUserEditor(uid: () => string): AdminUserEditor {
  const state = useAdminUserProfileDraft(uid)
  const { detail, profileVersion, draft, competing, self, load } = state
  const detailRead = useLatestQuery<undefined>(undefined)

  /** 刷新账号并独立报告任何读取失败的情况 */
  function refresh() {
    return detailRead.load(async (signal) => {
      await load(true, signal)
      return undefined
    })
  }

  // 联系方式以保存的账号资料为准，表单据此判断邮箱或手机号是否改过
  const contactsChanged = computed(
    () =>
      draft.value.email !== (detail.value?.user.email || '') ||
      draft.value.phone !== (detail.value?.user.phone || ''),
  )

  // 将表单和读取状态交给同一个编辑器，保存资料和修改头像都会更新这份账号版本
  const profile = { detail, profileVersion, draft, competing, self, contactsChanged }
  return reactive({
    ...profile,
    uid: computed(uid),
    dirty: state.formDraft.dirty,
    load,
    refresh,
    refreshing: detailRead.loading,
    refreshError: detailRead.error,
    refreshSelf: state.refreshSelf,
    selfRefreshError: state.selfRead.error,
    selfRefreshing: state.selfRead.loading,
    ...useAdminUserProfileSaving(uid, state),
    ...useAdminUserAvatar(uid, state),
  })
}

/** 描述了托管账号与其各个部分共享的状态和操作 */
export interface AdminUserEditor {
  /** 上传管理账号的新头像 */
  uploadAvatar: (file: Blob) => Promise<void>
  /** 移除管理的账号头像 */
  removeAvatar: () => Promise<void>
  /** 列出在服务器上也发生变化的草稿字段 */
  contested: string[]
  /** 保存捕获的个人资料，并报告该个人资料是否被接受 */
  save: () => Promise<boolean>
  /** 对最新存储的个人资料应用本地编辑 */
  rebase: () => Promise<void>
  /** 标识正在编辑的账号 */
  uid: string
  /** 报告草稿与其保存的基线是否不同 */
  dirty: boolean
  /** 读取账号信息，并可选保留本地编辑内容 */
  load: (preserveDraft?: boolean, signal?: AbortSignal) => Promise<void>
  /** 刷新管理账号信息 */
  refresh: () => Promise<boolean>
  /** 报告细节刷新是否处于待处理状态 */
  refreshing: boolean
  /** 包含最新的详细信息刷新失败 */
  refreshError: string
  /** 在这是编辑过的账号时，刷新登录账号 */
  refreshSelf: () => Promise<boolean> | undefined
  /** 包含未能刷新已登录账号的情况 */
  selfRefreshError: string
  /** 检查登录账号是否正在刷新 */
  selfRefreshing: boolean
  /** 保存最近接受的账号详细信息 */
  detail: AdminUserDetail | null
  /** 确定要保存草稿的存储版本 */
  profileVersion: string
  /** 包含可编辑的个人信息字段 */
  draft: AdminUserProfileDraft
  /** 向存储的个人资料报告了冲突的更新信息 */
  competing: boolean
  /** 报告管理员是否正在编辑自己的账号 */
  self: boolean
  /** 报告任一联系人是否与保存的账号不同 */
  contactsChanged: boolean
}
