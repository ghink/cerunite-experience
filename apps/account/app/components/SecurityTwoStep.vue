<script setup lang="ts">
const { t } = useLocale()
/** 接收共享的恢复代码状态和待处理的授权请求 */
defineProps<{ recovery: RecoveryCodes; request?: string }>()
const { user } = useAccount()
</script>
<template>
  <section class="panel p-6 sm:p-7" aria-labelledby="security-two-step-title">
    <div class="flex items-start gap-4">
      <span class="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-base-200 text-muted"
        ><AppIcon name="shield" :size="23"
      /></span>
      <div>
        <h2 id="security-two-step-title" class="section-title">
          {{ t('ui.two_step_verification') }}
        </h2>
        <p class="muted mt-2 text-xs leading-relaxed">
          {{ t('ui.an_authenticator_generates_one_time_codes_to_add_extra_protection') }}
        </p>
      </div>
      <span class="pill ml-auto shrink-0" :class="!user?.totp_enabled && 'pill-off'">{{
        user?.totp_enabled ? t('ui.on') : t('ui.off')
      }}</span>
    </div>
    <TotpEnrolment :recovery="recovery" />
    <RecoveryCodeDelivery :recovery="recovery" source="enrolment" />
    <TotpDisable v-if="user?.totp_enabled" :request="request" />
  </section>
</template>
