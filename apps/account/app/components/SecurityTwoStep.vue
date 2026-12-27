<script setup lang="ts">
const { t } = useLocale()
/** 接收共享的恢复代码状态和待处理的授权请求 */
defineProps<{ recovery: RecoveryCodes; request?: string }>()
const { user } = useAccount()
</script>
<template>
  <section class="panel overflow-hidden" aria-labelledby="security-two-step-title">
    <div class="flex flex-wrap items-start gap-4 border-b border-base-300 px-6 py-5">
      <span
        class="grid h-10 w-10 shrink-0 place-items-center rounded-xl"
        :class="user?.totp_enabled ? 'bg-success-soft text-success' : 'bg-base-200 text-muted'"
      >
        <AppIcon name="shield" :size="21" />
      </span>
      <div class="min-w-0 flex-1">
        <div class="flex flex-wrap items-center gap-2.5">
          <h3 id="security-two-step-title" class="section-title">
            {{ t('ui.two_step_verification') }}
          </h3>
          <span class="pill" :class="!user?.totp_enabled && 'pill-off'">
            {{ user?.totp_enabled ? t('ui.on') : t('ui.off') }}
          </span>
        </div>
        <p class="muted mt-1 text-xs leading-relaxed">
          {{ t('ui.an_authenticator_generates_one_time_codes_to_add_extra_protection') }}
        </p>
      </div>
    </div>
    <div class="px-6 pb-6">
      <TotpEnrolment :recovery="recovery" />
      <RecoveryCodeDelivery :recovery="recovery" source="enrolment" />
      <TotpDisable v-if="user?.totp_enabled" :request="request" />
    </div>
  </section>
</template>
