<script setup lang="ts">
const { t } = useLocale()
definePageMeta({ middleware: 'auth' })
useHead(() => ({ title: t('ui.sign_in_and_security') }))
const { user, refresh } = useAccount()
const route = useRoute()
const pendingAuthorisation = usePendingAuthorisation(
  () => route.query.request,
  refresh,
  () => route.query.ui_locales,
)
const recovery = useRecoveryCodes()
</script>
<template>
  <div>
    <PageHeading
      eyebrow="SECURITY & SIGN-IN"
      :title="t('ui.sign_in_and_security')"
      :description="t('ui.choose_sign_in_methods_that_keep_your_connections_secure')"
    />
    <section v-if="pendingAuthorisation.request.value" class="panel mb-6 space-y-4 p-6">
      <h2 class="section-title">{{ t('ui.continue_application_authorisation') }}</h2>
      <p class="muted text-sm">
        {{
          t('ui.after_updating_security_settings_return_to_the_original_application_authorisation')
        }}
      </p>
      <FormFeedback inline :error="pendingAuthorisation.error.value" />
      <button
        type="button"
        v-if="pendingAuthorisation.interaction.value"
        class="btn btn-primary"
        :disabled="pendingAuthorisation.loading.value"
        @click="pendingAuthorisation.continueAuthorisation"
      >
        {{ t('ui.continue_application_authorisation') }}
      </button>
      <button
        type="button"
        v-else
        class="btn btn-outline"
        :disabled="pendingAuthorisation.loading.value"
        @click="pendingAuthorisation.load"
      >
        {{ t('ui.reload') }}
      </button>
    </section>
    <div class="space-y-6">
      <AccountContacts v-if="user" :key="user.uid" />
      <SecurityPasskeys />
      <SecurityTwoStep :recovery="recovery" :request="pendingAuthorisation.request.value" />
      <RecoveryCodeRegeneration v-if="user?.totp_enabled" :recovery="recovery" />
      <SecurityPassword :request="pendingAuthorisation.request.value" />
      <SecurityAccountDeletion />
    </div>
  </div>
</template>
