<script setup lang="ts">
const { t } = useLocale()
/** 接收恢复代码的状态，以便重新生成 */
const props = defineProps<{ recovery: RecoveryCodes }>()
const sdk = useCeruniteAPI('account')
const { busy, error, success, run } = useFeedback()
const entry = useOneTimeCode()
const { code, notice } = entry
const unavailable = computed(() => props.recovery.unavailable.value)

/** 使用从未被第二次提交的代码生成新的恢复码 */
async function regenerate() {
  if (unavailable.value) return
  notice.value = ''

  // 新恢复码只展示一次，收到这一批后再清空用于确认身份的验证码
  await run(
    async () => {
      const accepted = await props.recovery.issue('regeneration', () =>
        sdk.call('postAccountRecoveryCodes', { body: { code: code.value } }),
      )
      if (accepted) entry.clear()
    },
    t('ui.new_recovery_codes_generated_all_old_recovery_codes_are_now'),
    entry.recovery,
  )
  if (error.value) await entry.focus()
}
</script>
<template>
  <section class="panel p-6" aria-labelledby="recovery-regeneration-title">
    <h3 id="recovery-regeneration-title" class="section-title">
      {{ t('ui.regenerate_recovery_codes') }}
    </h3>
    <p class="muted mt-2 text-xs">
      {{ t('ui.requires_recent_authentication_and_a_valid_authenticator_or_recovery_code') }}
    </p>
    <form class="mt-4 flex flex-wrap items-end gap-3" @submit.prevent="regenerate">
      <label class="field grow"
        >{{ t('ui.authenticator_code_recovery_code')
        }}<input
          :ref="entry.input"
          v-model.trim="code"
          name="recovery_totp_code"
          class="input mono"
          autocomplete="one-time-code"
          spellcheck="false"
          translate="no"
          required
          maxlength="32" /></label
      ><button type="submit" class="btn btn-outline h-12" :disabled="busy || unavailable">
        {{ t('ui.generate_new_recovery_codes') }}
      </button>
    </form>
    <DeliveryNotice :message="notice" />
    <FormFeedback :error="error" :success="success" class="mt-4" />
    <RecoveryCodeDelivery :recovery="recovery" source="regeneration" />
  </section>
</template>
