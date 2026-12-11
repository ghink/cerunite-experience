<script setup lang="ts">
import type { CaptchaProof, MessageDeliveryAvailability, PublicConfig } from '@cerunite/sdk/api'
/** 绑定账号标识符，该标识符由页面在步骤间保留 */
const identifier = defineModel<string>('identifier', { required: true })
/** 获取可用的投递路线、人工验证和登录继续操作 */
const props = defineProps<{
  preference?: PublicConfig['login_preference'] | undefined
  delivery?: MessageDeliveryAvailability | undefined
  captcha: (action: string) => Promise<CaptchaProof | undefined>
  complete: AuthenticationContinuation
}>()
const { t } = useLocale()
const sdk = useCeruniteAPI('account')
const { request, preserve, binding } = useAuthenticationContext()
const { busy, working, error, run } = useAuthenticationStep()
const choice = ref<PublicConfig['login_preference']>()
const submitted = ref(false)
const page = useAttemptGuard(() => binding.value)
const identifierField = ref<{ focus: () => void } | null>(null)
const passwordField = ref<HTMLInputElement>()
const { page: alternative, note: noteAlternative, clear: clearAlternative } = useEntryAlternative()
const contact = useContactCode(
  () => ({ identifier: identifier.value, purpose: 'login', request_id: request.value }),
  () => props.delivery,
  props.captcha,
  run,
)
const { challenge, code, cooldown, notice: codeNotice, field: codeField, sending } = contact
const { codeAvailable, canSendCode, contactLabel } = contact
// 管理员决定初始方式，用户的选择在当前登录请求中保留
const method = computed({
  /** 只在当前应用有可用发送方时展示验证码表单 */
  get: () => (codeAvailable.value ? (choice.value ?? props.preference ?? 'password') : 'password'),
  /** 记住用户为本次登录选择的验证方式 */
  set: (value: PublicConfig['login_preference']) => {
    choice.value = value
  },
})
const password = useEnteredSecret(() => JSON.stringify([method.value, binding.value]))
watch(
  binding,
  () => {
    choice.value = undefined
  },
  { flush: 'sync' },
)

// 将本次操作绑定到当前表单或路由，输入目标改变后旧请求自动失效
const guard = useAttemptGuard(
  () => JSON.stringify([identifier.value, method.value, binding.value, canSendCode.value]),
  withdraw,
)
const identifierLabel = computed(() =>
  method.value === 'password' ? t('ui.username_email_or_phone_number') : contactLabel.value,
)
watch(
  codeAvailable,
  (available) => {
    if (!available) choice.value = undefined
  },
  { flush: 'sync' },
)

/** 仅对配置了投递路由的标识符请求代码 */
function sendCode() {
  if (method.value === 'code' && canSendCode.value) return contact.send()
  return undefined
}

/** 撤回已交付的代码及之前尝试的结果 */
function withdraw() {
  contact.clear()
  clearAlternative()
  error.value = ''
}

/** 使用提供的代码进行登录，或者在通过人工验证后使用密码登录 */
async function authenticate(current: () => boolean) {
  if (method.value === 'code') {
    contact.required()
    const body = { challenge_id: challenge.value, code: code.value }
    submitted.value = true
    return sdk.call('postAuthCodeLogin', { body })
  }

  const captcha = await props.captcha('login')
  const body = {
    identifier: identifier.value,
    password: password.value,
    ...(captcha && { captcha }),
    request_id: request.value,
  }

  // 请求返回后先确认仍属于这一次操作，较早的响应不会更新当前页面
  if (!current()) return
  submitted.value = true
  return sdk.call('postAuthLogin', { body })
}

/** 使用选定的登录方式登录，并以接受的结果继续流程 */
async function submit() {
  // 登录请求可能跨过表单重置，普通结果跟随当前尝试，已建立的账号会话还要核对页面归属
  await run(
    () =>
      guard.attempt(async (current) => {
        const owner = page.capture()
        clearAlternative()
        try {
          const result = await authenticate(current)
          if (result && (current() || (result.user && page.current(owner))))
            await props.complete(result)
        } catch (failure) {
          if (current()) noteAlternative(failure)
          throw failure
        } finally {
          submitted.value = false
        }
      }),
    focusRejected,
  )
}

/** 返回焦点到被拒绝的登录方法所使用的输入界面 */
function focusRejected() {
  if (method.value === 'password') passwordField.value?.focus()
  else if (challenge.value) codeField.value?.focus()
}

/** 将焦点移动到账号标识符 */
function focusIdentifier() {
  identifierField.value?.focus()
}

/** 切换表单后，将焦点移到下一项需要填写或操作的控件 */
async function switchMethod() {
  method.value = method.value === 'password' ? 'code' : 'password'
  await nextTick()
  if (method.value === 'code' && canSendCode.value) codeField.value?.focusRequest()
  else if (method.value === 'password' && identifier.value) passwordField.value?.focus()
  else focusIdentifier()
}
/** 说明如何将焦点移动到账号标识符上 */
defineExpose({ focusIdentifier })
</script>
<template>
  <fieldset class="min-w-0" :disabled="submitted">
    <form class="space-y-5" @submit.prevent="submit">
      <IdentifierInput
        ref="identifierField"
        v-model="identifier"
        :label="identifierLabel"
        :placeholder="method === 'code' ? contactLabel : undefined"
        autocomplete="username webauthn"
      />
      <ContactCodeField
        v-if="method === 'code'"
        ref="codeField"
        v-model="code"
        :requested="!!challenge"
        :cooldown="cooldown"
        :notice="codeNotice"
        :sending="sending"
        :disabled="busy || !canSendCode"
        @send="sendCode"
      />
      <label v-else class="field"
        >{{ t('ui.password')
        }}<input
          ref="passwordField"
          v-model="password"
          type="password"
          class="input"
          autocomplete="current-password"
          minlength="1"
          maxlength="128"
          required
          :placeholder="t('ui.enter_your_password')"
      /></label>
      <FormFeedback :error="error" />
      <EntryAlternative :page="alternative" />
      <div
        v-if="codeAvailable || method === 'password'"
        class="flex flex-wrap items-center justify-between gap-3 text-sm"
      >
        <button
          v-if="codeAvailable"
          type="button"
          data-login-switch
          class="text-primary hover:underline"
          @click="switchMethod"
        >
          {{ method === 'password' ? t('ui.switch_to_code') : t('ui.switch_to_password') }}
        </button>
        <NuxtLink
          v-if="method === 'password'"
          :to="{ path: '/reset', query: preserve }"
          class="ml-auto text-xs text-primary hover:underline"
          >{{ t('ui.forgot_password') }}</NuxtLink
        >
      </div>
      <StepSubmit :label="t('ui.sign_in')" :working="working && !sending" :disabled="busy" />
    </form>
  </fieldset>
</template>
