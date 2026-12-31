<script setup lang="ts">
import { ApiError, type AccountUser, type JSONValue } from '@cerunite/sdk/api'
const { t } = useLocale()
const { user, refresh } = useAccount()
const accountUID = user.value?.uid

// 将本次操作绑定到当前表单或路由，输入目标改变后旧请求自动失效
const ownership = useAttemptGuard(() => user.value?.uid ?? '')
const generation = ownership.capture()
const ending = useSessionEndingChange()
const { busy, error, success, run } = useFeedback()
const sdk = useCeruniteAPI('account')
const { data: publicConfig } = usePublicConfig()
const avatarFile = ref<HTMLInputElement | null>(null)
const committedAvatar = ref<string>()
const refreshNeeded = ref(false)
const uidCopied = ref('')
const uidCopyFailed = ref(false)
let uidCopyTimer: ReturnType<typeof setTimeout> | undefined
let activeEditor = true

onScopeDispose(() => {
  activeEditor = false
  if (uidCopyTimer) clearTimeout(uidCopyTimer)
})

/** 复制 12 位账号 UID */
async function copyUID() {
  const uid = user.value?.uid
  if (!uid) return
  if (uidCopyTimer) clearTimeout(uidCopyTimer)
  try {
    await navigator.clipboard.writeText(uid)
    if (!activeEditor) return
    uidCopyFailed.value = false
    uidCopied.value = t('ui.copied')
  } catch {
    if (!activeEditor) return
    uidCopyFailed.value = true
    uidCopied.value = t('ui.copying_failed_show_the_value_and_copy_it_by_hand')
  }
  uidCopyTimer = setTimeout(() => {
    uidCopied.value = ''
    uidCopyFailed.value = false
  }, 3000)
}

/** 验证编辑器是否仍属于原始登录账号 */
function ownsProfile() {
  return !!accountUID && user.value?.uid === accountUID && ownership.current(generation)
}

/** 在写入个人资料之前需要编辑器的原始账号 */
function requireProfileAccount() {
  if (!ownsProfile()) throw ErrVerificationAccountChanged
}

/** 上传选定的个人头像 */
async function uploadAvatar(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  await run(async () => {
    requireProfileAccount()
    if (file.size > 5 * 1024 * 1024) throw ErrImageTooLarge
    const result = await sdk.call('postAccountAvatar', { body: file })
    await confirmChange(t('ui.avatar_updated'), result.avatar_url)
  })
  input.value = ''
}
/** 移除当前的个人资料图片 */
async function removeAvatar() {
  await run(async () => {
    requireProfileAccount()
    await sdk.call('deleteAccountAvatar')
    await confirmChange(t('ui.avatar_removed'), '')
  })
}
/** 复制当前账号的可编辑字段，与共享会话状态无关 */
function profileFields(account?: AccountUser | null) {
  return {
    display_name: account?.display_name || '',
    username: account?.username || '',
    profile: JSON.parse(JSON.stringify(account?.profile ?? {})) as Record<string, JSONValue>,
  }
}

/** 描述账号资料编辑器中的值 */
type ProfileFields = ReturnType<typeof profileFields>

const initial = profileFields(user.value)
const avatarURL = computed(() =>
  ownsProfile() ? (committedAvatar.value ?? user.value?.avatar_url) : undefined,
)
const name = ref(initial.display_name)
const username = ref(initial.username)
const profile = ref(initial.profile)
const version = ref(user.value?.updated_at)
const competing = ref(false)
const usernameSave = ref<'idle' | 'pending' | 'committed'>('idle')
const formDraft = useFormDraft(() => ({
  display_name: name.value,
  username: username.value,
  profile: profile.value,
}))
formDraft.reset()
const usernameChanged = computed(() => username.value !== (formDraft.saved()?.username ?? ''))

const usernameAdvice = computed(() => {
  if (username.value) return t('ui.username_after_change')
  const account = user.value
  const channels = publicConfig.value?.message_delivery
  const email = account?.email && (account.has_password || channels?.email.login)
  const phone = account?.phone && (account.has_password || channels?.sms.login)
  if (email && phone) return t('ui.username_removed_both')
  if (email) return t('ui.username_removed_email')
  if (phone) return t('ui.username_removed_phone')
  return t('ui.username_removed_other')
})

// 离开编辑页前检查草稿，存在未保存改动时交给用户决定
useUnsavedChangesGuard(
  () => ownsProfile() && usernameSave.value !== 'committed' && formDraft.dirty.value,
)
// 将通知语言保存在 profile.locale 中，工具栏只切换界面语言
const notificationLocale = computed({
  /** 返回存储的通知语言或实例默认语言 */
  get: () => (typeof profile.value.locale === 'string' ? profile.value.locale : ''),
  /** 更新编辑过的字段值 */
  set(value: string) {
    const next = { ...profile.value }
    if (value) next.locale = value
    else delete next.locale
    profile.value = next
  },
})

/** 在保存或重新基准之后应用草稿字段 */
function applyFields(fields: ProfileFields) {
  name.value = fields.display_name
  username.value = fields.username
  profile.value = fields.profile
}

/** 仅发送与表单显示版本相比发生变化的字段 */
function changedFields(saved: ProfileFields, edited: ProfileFields) {
  const patch: Partial<ProfileFields> = {}
  if (edited.display_name !== saved.display_name) patch.display_name = edited.display_name
  if (edited.username !== saved.username) patch.username = edited.username
  if (!sameDraftValue(saved.profile, edited.profile)) patch.profile = edited.profile
  return patch
}

/** 接受存储的修订版本，并应用自提供的快照以来所做的编辑 */
function adoptProfile(account: AccountUser, previous: ProfileFields) {
  const stored = profileFields(account)

  // 把本地改动与最新版本逐字段合并，单独保留双方都修改过的字段
  const { merged, contested } = rebaseDraft(previous, formDraft.capture(), stored, { nested: true })
  if (
    formDraft.rebase(stored, () => {
      applyFields(merged)
    })
  ) {
    version.value = account.updated_at
    competing.value = false
  }
  return contested.length
}

/** 在刷新会话之前宣布已完成的个人资料更改 */
async function confirmChange(message: string, avatar?: string) {
  if (!ownsProfile()) return
  if (avatar !== undefined) committedAvatar.value = avatar
  success.value = message
  await refreshProfile()
}

/** 刷新会话并推进一个仍可编辑的草稿 */
async function refreshProfile() {
  let session: Awaited<ReturnType<typeof refresh>>
  try {
    session = await refresh()
  } catch {
    refreshNeeded.value = ownsProfile()
    return
  }
  refreshNeeded.value = false
  committedAvatar.value = undefined
  const account = session?.user

  // 刷新完成后重新核对页面所属账号和草稿基线，再决定能否采用服务器返回的资料
  const saved = formDraft.saved()
  if (!ownsProfile() || !account || account.uid !== accountUID || !saved) return

  if (
    !formDraft.dirty.value ||
    Object.keys(changedFields(saved, profileFields(account))).length === 0
  )
    adoptProfile(account, saved)
}

/** 保存一个个人资料补丁，与原始版本保持一致，并保留所有后续编辑内容 */
async function save() {
  if (competing.value || !formDraft.dirty.value) return
  await run(submitProfile)
}

/** 提交当前草稿，并在更改登录名称期间锁定编辑功能 */
async function submitProfile() {
  requireProfileAccount()
  const saved = formDraft.saved()
  if (!saved) return

  // 保存这次提交的草稿副本，以便在请求返回后辨认用户随后输入的改动
  const submitted = formDraft.capture()
  const body = {
    ...changedFields(saved, submitted),
    ...(version.value !== undefined && { expected_updated_at: version.value }),
  }
  if (body.username !== undefined) usernameSave.value = 'pending'

  // 在需要登录之前，将存储的修订版本应用到其所有者上
  try {
    const result = await sdk.call('patchAccountProfile', { body })
    if (!ownsProfile()) return
    adoptProfile(result.user, submitted)
    if (result.login_required) {
      usernameSave.value = 'committed'
      await ending.finish(t('ui.account_security_settings_changed_sign_in_again'))
      return
    }
    await confirmChange(t('ui.profile_updated_2'))
  } catch (failure) {
    if (failure instanceof ApiError && failure.errorCode === 'user_profile_changed')
      competing.value = true
    throw failure
  } finally {
    if (usernameSave.value === 'pending') usernameSave.value = 'idle'
  }
}

/** 加载最新版本，并保留此表单未保存的更改，以便进行明确提交 */
async function rebase() {
  await run(async () => {
    const stored = (await refresh())?.user
    requireProfileAccount()
    if (!stored || stored.uid !== accountUID) throw ErrVerificationAccountChanged
    const saved = formDraft.saved()
    if (!saved) return
    const contested = adoptProfile(stored, saved)
    success.value = contested
      ? t('ui.the_latest_profile_is_loaded_and_your_changes_are_kept', { 0: contested })
      : t('ui.the_latest_profile_is_loaded_and_your_changes_are_kept_2')
  })
}
</script>
<template>
  <div>
    <PageHeading
      eyebrow="YOUR PROFILE"
      :title="t('ui.profile')"
      :description="t('ui.manage_your_display_information_and_sign_in_username')"
    />
    <FormFeedback :error="error" :success="success" class="mb-5" />
    <div
      v-if="refreshNeeded && user?.uid === accountUID"
      class="panel mb-5 flex flex-wrap items-center gap-3 p-4"
    >
      <p role="status">{{ t('ui.profile_session_refresh_pending') }}</p>
      <button type="button" class="btn btn-sm" :disabled="busy" @click="run(refreshProfile)">
        {{ t('ui.refresh') }}
      </button>
    </div>
    <RevisionConflictNotice
      v-if="competing"
      :message="t('ui.your_profile_changed_elsewhere_load_the_latest_version')"
      :busy="busy"
      @rebase="rebase"
    />

    <section class="panel mb-6 flex flex-wrap items-center gap-5 p-6">
      <div class="shrink-0">
        <AccountAvatar :src="avatarURL" :name="user?.display_name" class="h-20 w-20 text-2xl" />
      </div>
      <div class="min-w-0 flex-1">
        <div class="flex flex-wrap items-center gap-2.5">
          <h2 class="section-title">{{ user?.display_name || t('ui.avatar') }}</h2>
          <span v-if="user?.username" class="pill-muted mono" translate="no"
            >@{{ user.username }}</span
          >
        </div>
        <div class="muted mt-1.5 flex flex-wrap items-center gap-2 text-xs">
          <span class="mono" translate="no">UID {{ user?.uid }}</span>
          <button
            v-if="user?.uid"
            type="button"
            class="btn btn-outline min-h-10 px-3 text-xs sm:btn-xs sm:h-6 sm:min-h-6 sm:px-2"
            @click="copyUID"
          >
            {{ t('ui.copy') }}
          </button>
          <span
            role="status"
            :class="[uidCopyFailed ? 'text-error' : 'text-primary', !uidCopied && 'sr-only']"
            >{{ uidCopied }}</span
          >
          <span v-if="user?.created_at" aria-hidden="true">·</span>
          <span v-if="user?.created_at">{{
            t('ui.joined') + ' ' + displayDate(user.created_at)
          }}</span>
        </div>
        <p class="muted mt-2 text-xs">
          {{
            publicConfig?.avatar_upload_enabled
              ? t('ui.choose_an_image_up_to_5_mb_it_will_be')
              : t('ui.avatar_uploads_are_not_available_yet')
          }}
        </p>
        <div class="mt-3.5 flex flex-wrap gap-2">
          <input
            ref="avatarFile"
            type="file"
            accept="image/jpeg,image/png,image/webp"
            class="sr-only"
            tabindex="-1"
            aria-hidden="true"
            :aria-label="t('ui.choose_an_avatar')"
            :disabled="busy || !publicConfig?.avatar_upload_enabled"
            @change="uploadAvatar"
          />
          <button
            type="button"
            class="btn btn-outline min-h-10 sm:btn-sm sm:min-h-0"
            :disabled="busy || !publicConfig?.avatar_upload_enabled"
            @click="avatarFile?.click()"
          >
            {{ busy ? t('ui.processing') : t('ui.upload_avatar') }}
          </button>
          <button
            type="button"
            v-if="avatarURL"
            class="btn btn-ghost min-h-10 text-error sm:btn-sm sm:min-h-0"
            :disabled="busy"
            @click="removeAvatar"
          >
            {{ t('ui.remove_avatar') }}
          </button>
        </div>
      </div>
    </section>

    <form class="panel overflow-hidden" @submit.prevent="save">
      <div class="panel-head">
        <h2 class="section-title">{{ t('ui.basic_information') }}</h2>
        <span v-if="formDraft.dirty.value" class="pill pill-warn">{{
          t('ui.unsaved_changes_badge')
        }}</span>
      </div>
      <fieldset :disabled="usernameSave !== 'idle'" class="min-w-0 space-y-5 p-6">
        <div class="field-grid grid gap-5 sm:grid-cols-2">
          <label class="field"
            >{{ t('ui.nickname')
            }}<input
              v-model.trim="name"
              name="display_name"
              autocomplete="nickname"
              class="input"
              v-bind="displayNameLimit"
              required /></label
          ><label class="field"
            >{{ t('ui.sign_in_username')
            }}<input
              v-model.trim="username"
              name="username"
              class="input mono"
              maxlength="128"
              pattern="[A-Za-z_][A-Za-z0-9_]{0,127}"
              spellcheck="false"
              translate="no"
            /><small>{{
              t('ui.optional_starts_with_a_letter_or_underscore_and_contains_only')
            }}</small></label
          >
        </div>
        <div class="border-t border-base-300 pt-5">
          <label class="field sm:max-w-md"
            >{{ t('ui.notification_language')
            }}<select v-model="notificationLocale" class="select">
              <option value="">{{ t('ui.use_site_default') }}</option>
              <option value="zh-CN">{{ t('ui.simplified_chinese') }}</option>
              <option value="en">English</option>
              <option
                v-if="notificationLocale && !['zh-CN', 'en'].includes(notificationLocale)"
                :value="notificationLocale"
              >
                {{ notificationLocale }}
              </option></select
            ><small>{{
              t('ui.choose_a_language_for_account_notifications_change_the_page_language')
            }}</small></label
          >
        </div>
        <ProfileFields v-model="profile" />
        <p
          v-if="usernameChanged"
          id="profile-username-warning"
          role="status"
          class="rounded-xl border border-warning/35 bg-warning-soft px-4 py-3 text-xs leading-relaxed text-warning"
        >
          {{ t('ui.username_change_warning') }} {{ usernameAdvice }}
        </p>
        <div class="flex flex-wrap items-center justify-end gap-3 border-t border-base-300 pt-5">
          <button
            type="submit"
            class="btn btn-primary"
            :disabled="busy || competing || !formDraft.dirty.value"
            :aria-describedby="usernameChanged ? 'profile-username-warning' : undefined"
          >
            {{ t('ui.save_profile') }}
          </button>
        </div>
      </fieldset>
    </form>
  </div>
</template>
