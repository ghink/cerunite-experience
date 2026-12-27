<script setup lang="ts">
import type { CaptchaProof, MessageDeliveryAvailability } from '@cerunite/sdk/api'
/** 绑定密码被替换的账号的联系人信息 */
const identifier = defineModel<string>('identifier', { required: true })
/** 接收投递路线、人工验证和密码重置信息 */
const props = defineProps<{
  delivery?: MessageDeliveryAvailability | undefined
  captcha: (action: string) => Promise<CaptchaProof | undefined>
  complete: () => Promise<void>
}>()
const { t } = useLocale()
const sdk = useCeruniteAPI('account')
const { request, binding } = useAuthenticationContext()
const { busy, working, error, run } = useAuthenticationStep()
const showPassword = ref(false)
const passwordId = useId()
watch(
  binding,
  () => {
    showPassword.value = false
  },
  { flush: 'sync' },
)
const password = useEnteredSecret(() => binding.value)
const { minLength, lengthError, vPasswordValidity } = usePasswordPolicy(password)
const totpCode = useEnteredSecret(() => binding.value)
const identifierField = ref<{ focus: () => void } | null>(null)
const { page: alternative, note: noteAlternative, clear: clearAlternative } = useEntryAlternative()
const contact = useContactCode(
  () => ({ identifier: identifier.value, purpose: 'reset', request_id: request.value }),
  () => props.delivery,
  props.captcha,
  run,
)
const { challenge, code, cooldown, notice: codeNotice, sending } = contact
const { codeAvailable, canSendCode, contactLabel } = contact

// 将本次操作绑定到当前表单或路由，输入目标改变后旧请求自动失效
const page = useAttemptGuard(() => binding.value)
const guard = useAttemptGuard(
  () => JSON.stringify([identifier.value, binding.value, canSendCode.value]),
  withdraw,
)

/** 撤回已交付的代码及之前尝试的结果 */
function withdraw() {
  contact.clear()
  clearAlternative()
  error.value = ''
}

/** 替换拥有已验证联系人的账号的密码 */
async function replace(current: () => boolean) {
  const body = {
    challenge_id: challenge.value,
    code: code.value,
    password: password.value,
    ...(totpCode.value && { totp_code: totpCode.value }),
  }
  try {
    await sdk.call('postAuthReset', { body })
  } catch (failure) {
    if (current()) noteAlternative(failure)
    throw failure
  }
}

/** 将密码替换为验证后的联系人信息，然后返回登录页面 */
async function submit() {
  await run(() =>
    guard.attempt(async (current) => {
      const owner = page.capture()
      clearAlternative()
      contact.required()
      await replace(current)
      if (!page.current(owner)) return

      // 在将已接受的重置信息传递给页面之前，请清除已提交的秘密信息
      password.value = ''
      totpCode.value = ''
      await props.complete()
    }),
  )
}

/** 将焦点转移到账号联系人 */
function focusIdentifier() {
  identifierField.value?.focus()
}
/** 检查是否将焦点移动到账号联系人 */
defineExpose({ focusIdentifier })
</script>
<template>
  <p v-if="delivery && !codeAvailable" role="status" class="panel p-6 text-sm">
    {{ t('ui.verification_codes_unavailable') }}
  </p>
  <form v-else class="space-y-5" @submit.prevent="submit">
    <fieldset class="min-w-0" :disabled="working && !sending">
      <IdentifierInput
        ref="identifierField"
        v-model="identifier"
        :label="contactLabel"
        :placeholder="contactLabel"
      />
    </fieldset>
    <ContactCodeField
      :ref="contact.field"
      v-model="code"
      :requested="!!challenge"
      :cooldown="cooldown"
      :notice="codeNotice"
      :sending="sending"
      :disabled="busy || !canSendCode"
      @send="contact.send"
    />
    <div class="field">
      <label :for="passwordId">{{ t('ui.set_password') }}</label>
      <div class="relative">
        <input
          :id="passwordId"
          v-model="password"
          v-password-validity="lengthError"
          name="new_password"
          :type="showPassword ? 'text' : 'password'"
          class="input pr-12"
          autocomplete="new-password"
          required
          :placeholder="t('ui.at_least_0_characters', { 0: minLength })"
        />
        <button
          type="button"
          class="btn btn-ghost btn-square absolute right-1 top-1/2 min-h-10 min-w-10 -translate-y-1/2 sm:btn-xs sm:right-2 sm:min-h-0 sm:min-w-0"
          :aria-label="showPassword ? t('ui.hide_2') : t('ui.show')"
          :aria-pressed="showPassword"
          @click="showPassword = !showPassword"
        >
          <AppIcon :name="showPassword ? 'eye-off' : 'eye'" :size="16" />
        </button>
      </div>
      <PasswordStrengthMeter :password="password" :min-length="minLength" />
      <small>{{
        lengthError || t('ui.use_a_password_of_at_least_0_characters_and_do', { 0: minLength })
      }}</small>
    </div>
    <label class="field"
      >{{ t('ui.two_step_verification_code_required_when_enabled')
      }}<input
        v-model.trim="totpCode"
        name="totp_code"
        class="input mono"
        autocomplete="off"
        spellcheck="false"
        translate="no"
        :placeholder="t('ui.authenticator_code_or_recovery_code')"
    /></label>
    <FormFeedback :error="error" />
    <EntryAlternative :page="alternative" />
    <StepSubmit
      :label="t('ui.reset_password')"
      :working="working && !sending"
      :disabled="busy || !codeAvailable"
    />
  </form>
</template>
