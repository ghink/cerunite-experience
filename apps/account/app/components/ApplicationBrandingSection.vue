<script setup lang="ts">
import type { ApplicationDraft } from '~/utils/applicationForm'
const { t } = useLocale()
const { text: contentText } = useContentText()
/** 绑定由本节编辑的应用程序草稿 */
const draft = defineModel<ApplicationDraft>({ required: true })
const scopes = useApplicationScopes()
const granted = computed(() =>
  scopes.value.filter((scope) => draft.value.allowed_scopes.includes(scope.key)),
)
const displayName = computed(
  () =>
    contentText(draft.value.branding.display_name, draft.value.branding.display_name_i18n) ||
    contentText(draft.value.name, draft.value.name_i18n) ||
    t('ui.application_name'),
)
const addresses = useTranslated(
  () =>
    [
      { key: 'logo_url', label: t('ui.application_logo') },
      { key: 'dark_logo_url', label: t('ui.logo_for_dark_backgrounds') },
      { key: 'terms_url', label: t('ui.terms_of_service_url') },
      { key: 'privacy_url', label: t('ui.privacy_policy_url_2') },
    ] as const,
)
</script>
<template>
  <section class="panel space-y-5 p-6">
    <h2 class="section-title">{{ t('ui.branding') }}</h2>
    <p class="muted text-sm">
      {{ t('ui.choose_the_application_information_users_see_during_sign_in_and') }}
    </p>
    <div class="grid gap-6 lg:grid-cols-2">
      <div class="space-y-5">
        <LocalisedTextInput
          v-model="draft.branding.display_name"
          v-model:translations="draft.branding.display_name_i18n"
          field="branding.display_name"
          :label="t('ui.display_name')"
          :maxlength="80"
        />
        <label v-for="address in addresses" :key="address.key" class="field"
          >{{ address.label
          }}<input
            v-model.trim="draft.branding[address.key]"
            :data-validation-field="`branding.${address.key}`"
            class="input"
            type="url"
            maxlength="2048"
            placeholder="https://…"
        /></label>
      </div>
      <div class="rounded-2xl border border-base-300 p-6" :aria-label="t('ui.consent_preview')">
        <p class="eyebrow mb-6">{{ t('ui.consent_preview') }}</p>
        <ApplicationIdentity
          :branding="draft.branding"
          :name="draft.name"
          :name-i18n="draft.name_i18n"
        />
        <h3 class="mt-5 text-xl font-semibold">{{ displayName }}</h3>
        <p class="muted mt-3 text-sm">
          {{ t('ui.sign_in_with_your_account_and_review_the_requested_data') }}
        </p>
        <div
          v-if="draft.branding.dark_logo_url"
          class="mt-5 rounded-xl bg-slate-900 p-4 text-white"
        >
          <ApplicationIdentity
            :branding="draft.branding"
            :name="draft.name"
            :name-i18n="draft.name_i18n"
            dark
          />
        </div>
        <div class="mt-6 space-y-3">
          <p v-for="scope in granted" :key="scope.key" class="flex gap-2 text-sm">
            <AppIcon name="check" :size="17" />{{ scope.label }}
          </p>
        </div>
        <button type="button" class="btn btn-primary mt-6 w-full" disabled>
          {{ t('ui.agree_and_continue') }}
        </button>
        <p class="muted mt-5 text-center text-xs">{{ t('ui.powered_by_cerunite') }}</p>
      </div>
    </div>
  </section>
</template>
