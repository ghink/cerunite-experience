<script setup lang="ts">
import type { AdminUser } from '@cerunite/sdk/api'
import type { ConfirmationRequest } from '#imports'
/** 接收被管理账号的共享状态以及已发放初始密码的持有者信息 */
const props = defineProps<{
  editor: AdminUserEditor
  credential: ReturnType<typeof useOneTimeCredential>
}>()
const { t } = useLocale()
const sdk = useCeruniteAPI('admin')
const { confirm } = useConfirmation()
const { busy, error, success, run, mutate } = useAdminUserMutation(() => props.editor)
const user = computed(() => props.editor.detail?.user)
const uncollected = computed(() => props.credential.pending.value)
const authorityUnavailable = computed(
  () => busy.value || props.editor.refreshing || !!props.editor.refreshError,
)

/** 在提交的修订版本过时后，重新加载已确认的账号 */
async function refreshConflict(uid: string, failure: unknown) {
  if (
    !(failure instanceof ApiError) ||
    failure.errorCode !== 'user_profile_changed' ||
    props.editor.uid !== uid
  )
    return

  await props.editor.refresh()
}

/** 在行动开始时，根据显示的修订版本更新已确认的账号 */
function updateAuthority(
  observed: AdminUser,
  change: { admin?: boolean; disabled?: boolean },
  decision: ConfirmationRequest,
  message: string,
) {
  // 使用管理员看到的账号版本提交变更，遇到版本冲突再刷新该账号
  if (props.editor.uid !== observed.uid) return

  return mutate(
    decision,
    async (uid) => {
      try {
        await sdk.call('patchAdminUsersByUid', {
          params: { uid },
          body: { ...change, expected_updated_at: observed.updated_at },
        })
      } catch (failure) {
        await refreshConflict(uid, failure)
        throw failure
      }
    },
    message,
  )
}

/** 在确认后授予或撤销管理员访问权限 */
async function updateAdmin() {
  const observed = user.value
  if (!observed || authorityUnavailable.value) return

  const admin = !observed.admin

  // 按当前权限构造授予或撤销管理员身份的确认内容
  const decision = admin
    ? {
        title: t('ui.grant_system_administrator_access'),
        message: t('ui.this_user_will_be_able_to_manage_every_user_and'),
        action: t('ui.make_system_administrator'),
        danger: true,
        phrase: observed.uid,
        phraseLabel: t('ui.enter_the_user_uid_to_confirm'),
      }
    : {
        title: t('ui.remove_system_administrator_access'),
        message: t('ui.remove_administrator_access_the_user_will_be_signed_out_of'),
        action: t('ui.remove_administrator_status'),
        danger: true,
      }

  await updateAuthority(
    observed,
    { admin },
    decision,
    t('ui.administrator_status_updated_the_user_must_sign_in_again'),
  )
}

/** 为账号排队发送密码恢复邮件 */
async function sendPasswordLink() {
  const { uid } = props.editor
  await run(async () => {
    if (props.editor.uid !== uid) return
    await sdk.call('postAdminUsersByUidPasswordLink', { params: { uid } })
  }, t('ui.password_reset_email_queued_the_password_changes_only_after_email'))
}

/** 在确认后发送初始密码并刷新账号 */
async function resetPassword() {
  if (busy.value || uncollected.value) return
  const target = props.editor.uid
  const confirmed = await confirm({
    title: t('ui.reset_password'),
    message: t('ui.resetting_invalidates_the_old_password_and_signs_the_user_out'),
    action: t('ui.reset_password'),
    danger: true,
  })
  if (!confirmed || props.editor.uid !== target) return
  await run(async () => {
    const issued = await props.credential.issueAndCollect(
      () => sdk.call('postAdminUsersByUidPassword', { params: { uid: target } }),
      (result) =>
        props.editor.uid === target && props.editor.detail?.user.uid === target
          ? result.initial_password
          : undefined,
    )
    if (!issued) return

    // 刷新账号，无需重复输入已完成的密码
    success.value = t('ui.password_reset_save_it_now_and_deliver_it_securely_to')
    await props.editor.refresh()
  })
}

/** 在确认后禁用或恢复账号 */
async function updateStatus() {
  const observed = user.value
  if (!observed || authorityUnavailable.value) return
  const disabled = !observed.disabled
  await updateAuthority(
    observed,
    { disabled },
    {
      title: disabled ? t('ui.disable_account') : t('ui.restore_account'),
      message: disabled
        ? t('ui.disabling_signs_the_user_out_of_all_devices_and_prevents')
        : t('ui.restore_this_account'),
      action: disabled ? t('ui.disable_account') : t('ui.restore_account'),
      danger: disabled,
    },
    t('ui.account_status_updated'),
  )
}

/** 在输入 UID 后永久删除该账号 */
async function removeUser() {
  const { uid } = props.editor
  const confirmed = await confirm({
    title: t('ui.permanently_delete_user'),
    message: t('ui.this_permanently_deletes_the_user_with_their_sessions_sign_in'),
    action: t('ui.permanently_delete_user'),
    danger: true,
    phrase: uid,
    phraseLabel: t('ui.enter_the_user_uid_to_confirm'),
  })
  if (!confirmed || props.editor.uid !== uid) return
  await run(async () => {
    if (props.editor.uid !== uid) return
    await sdk.call('deleteAdminUsersByUid', { params: { uid }, body: { confirm_uid: uid } })
    await navigateTo('/admin/users')
  })
}
</script>
<template>
  <div v-if="editor.detail && user" class="space-y-5">
    <p v-if="editor.self" class="rounded-xl bg-base-200 p-4 text-sm">
      {{ t('ui.you_are_viewing_your_own_account_its_status_and_administrator') }}
      <NuxtLink to="/security" class="text-primary underline">{{
        t('ui.go_to_your_sign_in_and_security_settings')
      }}</NuxtLink>
    </p>
    <FormFeedback :error="error" :success="success" />
    <section class="panel p-6">
      <div class="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 class="section-title">{{ t('ui.system_administrator') }}</h2>
          <p class="muted mt-2 text-xs">
            {{
              user.admin
                ? t('ui.can_administer_the_entire_account_centre')
                : t('ui.can_manage_their_own_account_without_access_to_administration')
            }}
          </p>
          <p class="muted mt-1 text-xs">{{ t('ui.requires_totp_or_a_passkey_before_enabling') }}</p>
        </div>
        <button
          type="button"
          class="btn btn-outline btn-sm"
          :disabled="authorityUnavailable || editor.self"
          @click="updateAdmin"
        >
          {{ user.admin ? t('ui.remove_administrator_status') : t('ui.make_system_administrator') }}
        </button>
      </div>
    </section>
    <section class="panel p-6">
      <div class="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 class="section-title">{{ t('ui.password') }}</h2>
          <p class="muted mt-2 text-xs">
            {{
              editor.detail.has_password
                ? t('ui.a_password_is_set_you_can_generate_a_random_initial')
                : t('ui.no_password_is_set_you_can_generate_a_random_initial')
            }}
          </p>
          <p v-if="user.must_change_password" class="muted mt-1 text-xs">
            {{ t('ui.the_initial_password_must_be_changed_at_the_next_password') }}
          </p>
        </div>
        <button
          type="button"
          class="btn btn-outline btn-sm"
          :disabled="busy || editor.self || uncollected"
          @click="resetPassword"
        >
          {{ t('ui.reset_password') }}</button
        ><button
          type="button"
          class="btn btn-outline btn-sm"
          :disabled="busy || editor.self || !user.email || user.disabled"
          @click="sendPasswordLink"
        >
          {{ t('ui.send_reset_email') }}
        </button>
      </div>
    </section>
    <AdminTemporaryAccess
      :key="user.uid"
      :uid="user.uid"
      :eligible="!editor.self && !user.disabled"
      :revocable="!editor.self"
      :totp-enabled="user.totp_enabled"
      :password-expires-at="editor.detail.temporary_password_expires_at"
      :totp-paused-until="editor.detail.totp_paused_until"
      :refresh="editor.refresh"
    />
    <AdminUserLockouts :key="user.uid" :uid="user.uid" />
    <AdminUserFactors :editor="editor" />
    <section class="panel border-error/30 p-6">
      <h2 class="section-title">{{ t('ui.account_lifecycle') }}</h2>
      <p class="muted my-3 text-xs">
        {{ t('ui.disabled_users_cannot_sign_in_they_must_sign_in_again') }}
      </p>
      <div class="flex flex-wrap gap-3">
        <button
          type="button"
          class="btn btn-outline btn-sm"
          :disabled="authorityUnavailable || editor.self"
          @click="updateStatus"
        >
          {{ user.disabled ? t('ui.restore_account') : t('ui.disable_account') }}</button
        ><button
          type="button"
          class="btn btn-ghost btn-sm text-error"
          :disabled="busy || editor.self"
          @click="removeUser"
        >
          {{ t('ui.permanently_delete_user') }}
        </button>
      </div>
    </section>
  </div>
</template>
