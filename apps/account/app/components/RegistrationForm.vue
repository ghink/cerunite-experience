<!-- Lucian UX/UI Prompt #063 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#063 -->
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
const showPassword = ref(false)
watch(
  binding,
  () => {
    showPassword.value = false
  },
  { flush: 'sync' },
)
const nameInput = ref<HTMLInputElement | null>(null)
const identifierInput = ref<{ focus: () => void } | null>(null)
const passwordId = useId()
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
const progressStep = computed(() => {
  let step = 1
  if (identifier.value.trim() && challenge.value) step = 2
  if (step >= 2 && code.value.trim() && displayName.value.trim()) step = 3
  return step
})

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
  <form v-else class="ux u063-reg space-y-5" @submit.prevent="submit">
    <div class="space-y-2.5">
      <div class="u063-bar" aria-hidden="true">
        <i :class="{ on: progressStep >= 1 }" />
        <i :class="{ on: progressStep >= 2 }" />
        <i :class="{ on: progressStep >= 3 }" />
      </div>
      <div v-if="identifier.trim() || displayName.trim()" class="u063-chips">
        <button
          v-if="identifier.trim()"
          type="button"
          class="u063-chip"
          @click="identifierInput?.focus()"
        >
          <i aria-hidden="true"><AppIcon name="check" :size="10" /></i>
          <span class="mono" translate="no">{{ identifier }}</span>
        </button>
        <button
          v-if="displayName.trim()"
          type="button"
          class="u063-chip"
          @click="nameInput?.focus()"
        >
          <i aria-hidden="true"><AppIcon name="check" :size="10" /></i>
          <span>{{ displayName }}</span>
        </button>
      </div>
    </div>
    <fieldset class="min-w-0" :disabled="working && !sending">
      <IdentifierInput
        ref="identifierInput"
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
    <label class="field"
      >{{ t('ui.your_display_name')
      }}<input
        ref="nameInput"
        v-model="displayName"
        name="display_name"
        class="input"
        autocomplete="nickname"
        v-bind="displayNameLimit"
        :placeholder="t('ui.what_should_we_call_you')"
        required
    /></label>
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
    <FormFeedback :error="error" />
    <EntryAlternative :page="alternative" />
    <StepSubmit
      :label="t('ui.create_account')"
      :working="working && !sending"
      :disabled="busy || !codeAvailable"
    />
  </form>
</template>
<style scoped>
.u063-bar {
  display: flex;
  gap: 6px;
}
.u063-bar i {
  flex: 1;
  height: 5px;
  border-radius: 3px;
  background: var(--color-base-300);
  overflow: hidden;
}
.u063-bar i::after {
  content: '';
  display: block;
  height: 100%;
  border-radius: inherit;
  background: var(--ux-grad);
  transform: scaleX(0);
  transform-origin: 0 50%;
  transition: transform 0.55s var(--ux-ease);
}
.u063-bar i.on::after {
  transform: none;
}
.u063-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.u063-chip {
  height: 30px;
  padding: 0 11px 0 7px;
  border: 0;
  border-radius: 999px;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  background: var(--color-base-200);
  font-size: 12px;
  font-weight: 600;
  color: var(--ui-muted);
  max-width: 100%;
  transition: background-color 0.2s;
}
.u063-chip:hover {
  background: var(--color-base-300);
}
.u063-chip i {
  width: 16px;
  height: 16px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: var(--color-success);
  color: var(--color-success-content);
  flex: none;
}
.u063-chip span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
@media (prefers-reduced-motion: reduce) {
  .u063-bar i::after,
  .u063-chip {
    transition: none;
  }
}
</style>
