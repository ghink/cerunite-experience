<script setup lang="ts">
import type { ApplicationDraft } from '~/utils/applicationForm'
const { t } = useLocale()
/** 绑定由本节编辑的应用程序草稿 */
const draft = defineModel<ApplicationDraft>({ required: true })
const lifetimes = useTranslated(
  () =>
    [
      { key: 'access_token_seconds', label: t('ui.access_validity_seconds'), min: 60, max: 3600 },
      {
        key: 'id_token_seconds',
        label: t('ui.identity_credential_validity_seconds'),
        min: 60,
        max: 3600,
      },
      {
        key: 'refresh_token_days',
        label: t('ui.refresh_token_absolute_lifetime_days'),
        min: 1,
        max: 90,
      },
      {
        key: 'max_session_age_seconds',
        label: t('ui.maximum_authentication_age_seconds_0_adds_no_limit'),
        min: 0,
        max: 7776000,
      },
    ] as const,
)
</script>
<template>
  <section class="panel space-y-5 p-6">
    <h2 class="section-title">{{ t('ui.sign_in_and_security') }}</h2>
    <div class="field-grid mt-4 grid gap-4 sm:grid-cols-2">
      <label v-for="lifetime in lifetimes" :key="lifetime.key" class="field"
        >{{ lifetime.label
        }}<input
          v-model.number="draft[lifetime.key]"
          :data-validation-field="lifetime.key"
          class="input"
          type="number"
          :min="lifetime.min"
          :max="lifetime.max"
          required
      /></label>
    </div>
    <label v-if="draft.kind === 'confidential'" class="flex items-center gap-3"
      ><input
        v-model="draft.allow_without_pkce"
        data-validation-field="allow_without_pkce"
        type="checkbox"
      />{{ t('ui.allow_standard_backend_sign_in') }}</label
    >
    <label class="my-4 flex gap-2 text-sm"
      ><input v-model="draft.require_mfa" data-validation-field="require_mfa" type="checkbox" />{{
        t('ui.require_two_step_verification')
      }}</label
    >
    <label v-if="draft.kind === 'public'" class="my-4 flex items-start gap-2 text-sm">
      <input
        v-model="draft.allow_device_authorization"
        data-validation-field="allow_device_authorization"
        type="checkbox"
      />
      <span
        >{{ t('ui.allow_device_authorisation')
        }}<small class="muted mt-1 block">{{
          t('ui.let_users_confirm_sign_in_on_tvs_and_other_devices')
        }}</small></span
      >
    </label>
    <label class="my-4 flex items-start gap-2 text-sm">
      <input
        v-model="draft.allow_impersonation"
        data-validation-field="allow_impersonation"
        type="checkbox"
      />
      <span
        >{{ t('ui.allow_administrators_to_impersonate_regular_users')
        }}<small class="muted mt-1 block">{{
          t('ui.allow_administrators_to_temporarily_view_the_application_as_a_regular')
        }}</small></span
      >
    </label>
  </section>
</template>
