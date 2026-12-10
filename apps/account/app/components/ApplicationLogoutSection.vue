<script setup lang="ts">
import type { ApplicationDraft } from '~/utils/applicationForm'
const { t } = useLocale()
/** 绑定由本节编辑的应用程序草稿 */
const draft = defineModel<ApplicationDraft>({ required: true })
</script>
<template>
  <section class="panel space-y-5 p-6">
    <h2 class="section-title">{{ t('ui.sign_out_notifications') }}</h2>
    <label class="field"
      >{{ t('ui.front_channel_logout_url_optional') }}
      <input
        v-model.trim="draft.frontchannel_logout_uri"
        data-validation-field="frontchannel_logout_uri"
        type="url"
        class="input mono text-xs"
        maxlength="2048"
        placeholder="https://app.example.com/frontchannel-logout"
      />
      <small>{{ t('ui.enter_the_application_address_for_browser_sign_out_notifications') }}</small>
    </label>
    <label class="flex items-center gap-3 text-sm"
      ><input
        v-model="draft.frontchannel_logout_session_required"
        data-validation-field="frontchannel_logout_session_required"
        type="checkbox"
        class="checkbox checkbox-sm"
        :disabled="!draft.frontchannel_logout_uri"
      />{{ t('ui.include_the_sign_in_identifier_in_browser_sign_out_notifications') }}</label
    >
    <label class="field"
      >{{ t('ui.back_channel_logout_url_optional') }}
      <input
        v-model.trim="draft.backchannel_logout_uri"
        data-validation-field="backchannel_logout_uri"
        type="url"
        class="input mono text-xs"
        maxlength="2048"
        placeholder="https://app.example.com/auth/backchannel-logout"
      />
      <small>{{ t('ui.enter_the_application_service_address_for_sign_out_notifications') }}</small>
    </label>
    <label class="flex items-center gap-3 text-sm">
      <input
        v-model="draft.backchannel_logout_session_required"
        data-validation-field="backchannel_logout_session_required"
        type="checkbox"
        class="checkbox checkbox-sm"
        :disabled="!draft.backchannel_logout_uri"
      />{{ t('ui.include_the_sign_in_identifier_in_sign_out_notifications') }}
    </label>
    <p class="muted text-xs">
      {{ t('ui.confirm_that_the_application_supports_sign_out_notifications_before_enabling') }}
    </p>
  </section>
</template>
