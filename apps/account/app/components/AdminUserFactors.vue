<script setup lang="ts">
import type { Passkey } from '@cerunite/sdk/api'
/** 接收被管理的账号的共享状态 */
const props = defineProps<{ editor: AdminUserEditor }>()
const { t } = useLocale()
const sdk = useCeruniteAPI('admin')
const { busy, error, success, mutate } = useAdminUserMutation(() => props.editor)
const unavailable = computed(
  () => busy.value || props.editor.refreshing || !!props.editor.refreshError,
)

/** 在确认后移除一种第二验证因素，并刷新账号 */
function removeFactor(kind: 'totp' | 'recovery') {
  // 删除验证器会连同恢复码一起清除，单独清除恢复码时使用另一组确认提示
  const action = kind === 'totp' ? t('ui.remove_the_authenticator') : t('ui.clear_recovery_codes')
  return mutate(
    {
      title: action,
      message:
        kind === 'totp'
          ? t('ui.removing_totp_also_clears_recovery_codes_and_signs_out_all')
          : t('ui.clear_all_recovery_codes_and_sign_out_all_this_user'),
      action,
      danger: true,
    },
    (uid) => sdk.call('deleteAdminUsersByUidFactorsByKind', { params: { uid, kind } }),
    kind === 'totp' ? t('ui.totp_and_recovery_codes_removed') : t('ui.recovery_codes_cleared'),
  )
}

/** 在确认后移除一个通行密钥并刷新账号 */
function removePasskey(key: Passkey) {
  return mutate(
    {
      title: t('ui.remove_the_passkey_0', { 0: key.name }),
      message: t('ui.delete_this_passkey_and_sign_out_all_this_user_s'),
      action: t('ui.remove_passkey'),
      danger: true,
    },
    (uid) =>
      sdk.call('deleteAdminUsersByUidFactorsByKindById', {
        params: { uid, kind: 'passkey', id: key.id },
      }),
    t('ui.passkey_removed'),
  )
}
</script>
<template>
  <section v-if="editor.detail" class="panel p-6">
    <h2 class="section-title">{{ t('ui.authentication_methods') }}</h2>
    <p class="muted mt-2 text-xs">
      {{ t('ui.removing_a_sign_in_method_signs_the_user_out_administrators') }}
    </p>
    <FormFeedback :error="error" :success="success" />
    <div class="mt-5 flex items-center justify-between gap-4 border-t border-base-300 py-4">
      <div>
        <p class="text-sm">{{ t('ui.authenticator_totp') }}</p>
        <p class="muted mt-1 text-xs">
          {{ editor.detail.user.totp_enabled ? t('ui.linked') : t('ui.not_linked') }}
        </p>
      </div>
      <button
        v-if="editor.detail.user.totp_enabled"
        type="button"
        class="btn btn-ghost btn-sm text-error"
        :disabled="unavailable || editor.self"
        @click="removeFactor('totp')"
      >
        {{ t('ui.remove') }}
      </button>
    </div>
    <div class="flex items-center justify-between gap-4 border-t border-base-300 py-4">
      <div>
        <p class="text-sm">{{ t('ui.recovery_codes') }}</p>
        <p class="muted mt-1 text-xs">
          {{
            t('ui.0_remaining_the_original_recovery_codes_cannot_be_viewed', {
              0: editor.detail.recovery_codes_remaining,
            })
          }}
        </p>
      </div>
      <button
        v-if="editor.detail.recovery_codes_remaining"
        type="button"
        class="btn btn-ghost btn-sm text-error"
        :disabled="unavailable || editor.self"
        @click="removeFactor('recovery')"
      >
        {{ t('ui.clear') }}
      </button>
    </div>
    <h3 class="border-t border-base-300 pt-4 text-sm font-medium">
      {{ t('ui.passkeys_0', { 0: editor.detail.passkeys.length }) }}
    </h3>
    <p v-if="!editor.detail.passkeys.length" class="muted mt-3 text-xs">
      {{ t('ui.no_passkeys_linked') }}
    </p>
    <div
      v-for="key in editor.detail.passkeys"
      :key="key.id"
      class="mt-3 flex items-center justify-between gap-4 rounded-lg bg-base-200 p-4"
    >
      <div class="min-w-0">
        <p class="truncate text-sm">{{ key.name }}</p>
        <p class="muted mt-1 text-xs">
          {{ t('ui.added_on_0', { 0: displayDate(key.created_at) }) }}
        </p>
      </div>
      <button
        type="button"
        class="btn btn-ghost btn-sm text-error"
        :disabled="unavailable || editor.self"
        @click="removePasskey(key)"
      >
        {{ t('ui.remove') }}
      </button>
    </div>
  </section>
</template>
