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

    <div class="space-y-8">
      <section class="space-y-4" aria-labelledby="security-group-signin-heading">
        <h2 id="security-group-signin-heading" class="eyebrow px-1">
          {{ t('ui.security_group_sign_in') }}
        </h2>
        <div class="space-y-4">
          <SecurityPasskeys />
          <SecurityPassword :request="pendingAuthorisation.request.value" />
        </div>
      </section>

      <section class="space-y-4" aria-labelledby="security-group-recovery-heading">
        <h2 id="security-group-recovery-heading" class="eyebrow px-1">
          {{ t('ui.security_group_two_step_recovery') }}
        </h2>
        <div class="space-y-4">
          <SecurityTwoStep :recovery="recovery" :request="pendingAuthorisation.request.value" />
          <RecoveryCodeRegeneration v-if="user?.totp_enabled" :recovery="recovery" />
          <AccountContacts v-if="user" :key="user.uid" heading="h3" />
        </div>
      </section>

      <section class="space-y-4" aria-labelledby="security-group-danger-heading">
        <h2 id="security-group-danger-heading" class="eyebrow px-1 text-error">
          {{ t('ui.security_group_danger') }}
        </h2>
        <SecurityAccountDeletion />
      </section>
    </div>
  </div>
</template>
