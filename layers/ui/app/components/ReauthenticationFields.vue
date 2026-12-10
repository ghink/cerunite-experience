<script setup lang="ts">
const { t } = useLocale()
/** 接收共享的凭据状态以及其控件是否不可用 */
const props = defineProps<{ proof: ReauthenticationProof; disabled?: boolean }>()
/** 宣布请求确认码 */
defineEmits<{ send: [] }>()
const identifier = useId()
const {
  withoutPassword,
  secondFactor,
  contacts,
  channels,
  channel,
  password,
  contactCode,
  factorCode,
  challenge,
  notice,
  wait,
} = props.proof
const sendLabel = computed(() => {
  if (wait.value) return t('ui.resend_in_0_seconds', { 0: wait.value })
  if (challenge.value) return t('ui.send_the_code_again')
  return channel.value === 'phone'
    ? t('ui.send_a_code_to_my_phone')
    : t('ui.send_a_code_to_my_email')
})
</script>
<template>
  <label v-if="!withoutPassword" class="field"
    >{{ t('ui.current_password')
    }}<input
      :ref="props.proof.passwordInput"
      v-model="password"
      class="input"
      type="password"
      autocomplete="current-password"
      required
      :disabled="disabled"
  /></label>
  <template v-else-if="channel">
    <p :id="`${identifier}-explanation`" class="muted text-sm leading-relaxed sm:col-span-2">
      {{ t('ui.this_account_has_no_password_confirm_your_identity_with_a') }}
    </p>
    <fieldset v-if="channels.length > 1" class="space-y-2 sm:col-span-2">
      <legend class="text-sm">{{ t('ui.where_to_receive_the_code') }}</legend>
      <label v-for="item in channels" :key="item" class="flex items-center gap-2 text-sm"
        ><input
          v-model="channel"
          type="radio"
          class="radio radio-sm"
          :name="`${identifier}-channel`"
          :value="item"
          :disabled="disabled"
        />{{ item === 'phone' ? t('ui.phone_number_2') : t('ui.email_address')
        }}<span class="muted break-all">{{ contacts[item] }}</span></label
      >
    </fieldset>
    <p v-else class="muted break-all text-sm sm:col-span-2">
      {{ t('ui.the_code_will_be_sent_to_0', { 0: contacts[channel] }) }}
    </p>
    <div class="field">
      <label :for="`${identifier}-code`">{{ t('ui.verification_code') }}</label>
      <div class="flex gap-2">
        <input
          :id="`${identifier}-code`"
          :ref="props.proof.codeInput"
          v-model.trim="contactCode"
          class="input min-w-0 flex-1"
          autocomplete="one-time-code"
          inputmode="numeric"
          maxlength="12"
          required
          :aria-describedby="`${identifier}-explanation`"
          :disabled="disabled || !challenge"
        /><button
          :ref="props.proof.sendControl"
          type="button"
          class="btn btn-outline h-12 border-base-300 text-xs"
          :disabled="disabled || wait > 0"
          @click="$emit('send')"
        >
          {{ sendLabel }}
        </button>
      </div>
    </div>
    <DeliveryNotice :message="notice" class="sm:col-span-2" />
  </template>
  <p v-else role="alert" class="text-sm leading-relaxed text-error sm:col-span-2">
    {{ t('ui.this_account_has_no_password_and_no_email_address_or') }}
  </p>
  <label v-if="secondFactor && (!withoutPassword || channel)" class="field"
    >{{ t('ui.authenticator_code_recovery_code')
    }}<input
      v-model.trim="factorCode"
      class="input"
      autocomplete="one-time-code"
      maxlength="32"
      required
      :disabled="disabled"
  /></label>
</template>
