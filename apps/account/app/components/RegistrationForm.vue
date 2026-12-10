<script setup lang="ts">
import type { CaptchaProof, MessageDeliveryAvailability } from '@cerunite/sdk/api'
/** 绑定成为新账号标识符的联系人 */
const identifier = defineModel<string>('identifier', { required: true })
/** 接收投递路线、人工验证和注册流程的继续 */
const props = defineProps<{
  delivery?: MessageDeliveryAvailability | undefined
  captcha: (action: string) => Promise<CaptchaProof | undefined>
  complete: AuthenticationContinuation
}>()
const { t } = useLocale()
const sdk = useCeruniteAPI('account')
const { request, binding } = useAuthenticationContext()
const { busy, working, error, run } = useAuthenticationStep()
const displayName = ref('')
const password = useEnteredSecret(() => binding.value)
const { minLength, lengthError, vPasswordValidity } = usePasswordPolicy(password)
const { page: alternative, note: noteAlternative, clear: clearAlternative } = useEntryAlternative()
const contact = useContactCode(
  () => ({ identifier: identifier.value, purpose: 'register', request_id: request.value }),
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

/** 使用验证后的联系人创建账号，并以结果继续流程 */
async function submit() {
  await run(() =>
    guard.attempt(async (current) => {
      const owner = page.capture()
      clearAlternative()
      contact.required()
      const body = {
        challenge_id: challenge.value,
        code: code.value,
        password: password.value,
        display_name: displayName.value,
      }
      try {
        const result = await sdk.call('postAuthRegister', { body })

        // 服务器返回时页面可能已经切换，只有发起注册的页面仍在显示才继续登录流程
        if (page.current(owner)) await props.complete(result)
      } catch (failure) {
        if (current()) noteAlternative(failure)
        throw failure
      }
    }),
  )
}
</script>
<template>
  <p v-if="delivery && !codeAvailable" role="status" class="panel p-6 text-sm">
    {{ t('ui.verification_codes_unavailable') }}
  </p>
  <form v-else class="space-y-5" @submit.prevent="submit">
    <label class="field"
      >{{ t('ui.your_display_name')
      }}<input
        v-model="displayName"
        class="input"
        autocomplete="nickname"
        v-bind="displayNameLimit"
        :placeholder="t('ui.what_should_we_call_you')"
        required
    /></label>
    <fieldset class="min-w-0" :disabled="working && !sending">
      <IdentifierInput v-model="identifier" :label="contactLabel" :placeholder="contactLabel" />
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
    <label class="field"
      >{{ t('ui.set_password')
      }}<input
        v-model="password"
        v-password-validity="lengthError"
        type="password"
        class="input"
        autocomplete="new-password"
        required
        :placeholder="t('ui.at_least_0_characters', { 0: minLength })"
      /><small>{{
        lengthError || t('ui.use_a_password_of_at_least_0_characters_and_do', { 0: minLength })
      }}</small></label
    >
    <FormFeedback :error="error" />
    <EntryAlternative :page="alternative" />
    <StepSubmit
      :label="t('ui.create_account')"
      :working="working && !sending"
      :disabled="busy || !codeAvailable"
    />
  </form>
</template>
