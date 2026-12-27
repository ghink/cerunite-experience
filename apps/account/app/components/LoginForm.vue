<!-- Lucian UX/UI Prompt #403 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#403 -->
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
/** 同步当前选择的登录标签模式给外层容器 */
const emit = defineEmits<{ 'update:method': [value: PublicConfig['login_preference']] }>()
const { t } = useLocale()
const sdk = useCeruniteAPI('account')
const { request, preserve, binding } = useAuthenticationContext()
const { busy, working, error, run } = useAuthenticationStep()
const choice = ref<PublicConfig['login_preference']>()
const submitted = ref(false)
const showPassword = ref(false)
const shaking = ref(false)
const page = useAttemptGuard(() => binding.value)
const identifierField = ref<{ focus: () => void } | null>(null)
const passwordField = ref<HTMLInputElement>()
const passwordTab = ref<HTMLButtonElement | null>(null)
const codeTab = ref<HTMLButtonElement | null>(null)
const panelId = useId()
const passwordTabId = useId()
const codeTabId = useId()
const passwordInputId = useId()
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
const activeTabId = computed(() => (method.value === 'code' ? codeTabId : passwordTabId))
const password = useEnteredSecret(() => JSON.stringify([method.value, binding.value]))
watch(
  binding,
  () => {
    choice.value = undefined
    showPassword.value = false
    shaking.value = false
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
watch(
  method,
  (current) => {
    showPassword.value = false
    shaking.value = false
    emit('update:method', current)
  },
  { immediate: true },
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
  shaking.value = false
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
          if (current()) {
            noteAlternative(failure)
            if (method.value === 'password') {
              shaking.value = false
              void nextTick(() => {
                shaking.value = true
              })
            }
          }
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

/** 切换到指定的登录模式并聚焦下一项控件 */
async function selectMethod(nextMethod: PublicConfig['login_preference'], keepTabFocus = false) {
  if (method.value === nextMethod) return
  method.value = nextMethod
  await nextTick()
  if (keepTabFocus) {
    ;(nextMethod === 'code' ? codeTab.value : passwordTab.value)?.focus()
    return
  }
  if (method.value === 'code' && canSendCode.value) codeField.value?.focusRequest()
  else if (method.value === 'password' && identifier.value) passwordField.value?.focus()
  else focusIdentifier()
}

/** 处理 WAI-ARIA 标签栏的左右方向键、Home 与 End 漫游焦点 */
function onTabKeydown(event: KeyboardEvent) {
  let target: PublicConfig['login_preference'] | undefined
  if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
    target = method.value === 'password' ? 'code' : 'password'
  } else if (event.key === 'Home') {
    target = 'password'
  } else if (event.key === 'End') {
    target = 'code'
  }
  if (!target) return
  event.preventDefault()
  void selectMethod(target, true)
}

/** 切换表单后，将焦点移到下一项需要填写或操作的控件 */
async function switchMethod() {
  await selectMethod(method.value === 'password' ? 'code' : 'password')
}
/** 说明如何将焦点移动到账号标识符上 */
defineExpose({ focusIdentifier })
</script>
<template>
  <fieldset class="ux u403 min-w-0" :disabled="submitted">
    <div
      v-if="codeAvailable"
      class="mode-tabs"
      role="tablist"
      :aria-label="t('ui.sign_in')"
      @keydown="onTabKeydown"
    >
      <button
        :id="passwordTabId"
        ref="passwordTab"
        type="button"
        role="tab"
        class="mode-tab"
        :class="{ active: method === 'password' }"
        :aria-selected="method === 'password'"
        :aria-controls="panelId"
        :tabindex="method === 'password' ? 0 : -1"
        @click="selectMethod('password')"
      >
        {{ t('ui.password_sign_in_tab') }}
      </button>
      <button
        :id="codeTabId"
        ref="codeTab"
        type="button"
        role="tab"
        class="mode-tab"
        :class="{ active: method === 'code' }"
        :aria-selected="method === 'code'"
        :aria-controls="panelId"
        :tabindex="method === 'code' ? 0 : -1"
        @click="selectMethod('code')"
      >
        {{ t('ui.code_or_link_sign_in_tab') }}
      </button>
    </div>
    <form
      :id="panelId"
      :role="codeAvailable ? 'tabpanel' : undefined"
      :aria-labelledby="codeAvailable ? activeTabId : undefined"
      class="space-y-4"
      @submit.prevent="submit"
    >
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
      <div v-else class="field">
        <label :for="passwordInputId">{{ t('ui.password') }}</label>
        <div class="u403-pw-wrap" :class="{ 'is-shake': shaking }" @animationend="shaking = false">
          <input
            :id="passwordInputId"
            ref="passwordField"
            v-model="password"
            name="password"
            :type="showPassword ? 'text' : 'password'"
            class="input pr-12"
            autocomplete="current-password"
            minlength="1"
            maxlength="128"
            required
            :placeholder="t('ui.enter_your_password')"
          />
          <button
            type="button"
            class="u403-eye"
            :aria-label="showPassword ? t('ui.hide_2') : t('ui.show')"
            :aria-pressed="showPassword"
            @click="showPassword = !showPassword"
          >
            <svg viewBox="0 0 20 20" aria-hidden="true">
              <g class="lid">
                <path d="M2 10s3-5.2 8-5.2S18 10 18 10s-3 5.2-8 5.2S2 10 2 10z" />
                <circle cx="10" cy="10" r="2.4" />
              </g>
              <g class="lash">
                <path d="M3 10.4c2 2.4 4.4 3.4 7 3.4s5-1 7-3.4M6 13l-1 1.6M10 14v1.8M14 13l1 1.6" />
              </g>
            </svg>
          </button>
        </div>
      </div>
      <FormFeedback :error="error" />
      <EntryAlternative :page="alternative" />
      <button
        v-if="codeAvailable"
        type="button"
        data-login-switch
        class="sr-only"
        aria-hidden="true"
        tabindex="-1"
        @click="switchMethod"
      >
        {{ method === 'password' ? t('ui.switch_to_code') : t('ui.switch_to_password') }}
      </button>
      <div
        v-if="method === 'password'"
        class="flex flex-wrap items-center justify-end gap-3 text-xs"
      >
        <NuxtLink
          :to="{ path: '/reset', query: preserve }"
          class="inline-flex min-h-10 items-center font-medium text-primary hover:underline sm:min-h-0"
          >{{ t('ui.forgot_password') }}</NuxtLink
        >
      </div>
      <StepSubmit :label="t('ui.sign_in')" :working="working && !sending" :disabled="busy" />
    </form>
  </fieldset>
</template>
<style scoped>
.mode-tabs {
  display: flex;
  gap: 22px;
  border-bottom: 1px solid var(--color-base-300);
  margin-bottom: 20px;
}
.mode-tab {
  position: relative;
  display: inline-flex;
  align-items: center;
  min-height: 44px;
  padding: 0 0 8px;
  border: 0;
  background: none;
  font-size: 14px;
  font-weight: 550;
  color: var(--ui-muted);
  transition: color 0.18s var(--ux-ease);
}
.mode-tab:hover {
  color: var(--color-base-content);
}
.mode-tab.active {
  color: var(--color-base-content);
  font-weight: 660;
}
.mode-tab.active::after {
  content: '';
  position: absolute;
  left: 0;
  right: 0;
  bottom: -1px;
  height: 2px;
  border-radius: 2px;
  background: var(--color-primary);
}
.u403-pw-wrap {
  position: relative;
}
.u403-pw-wrap.is-shake {
  animation: u403-shake 0.45s cubic-bezier(0.36, 0.07, 0.19, 0.97);
}
@keyframes u403-shake {
  15% {
    transform: translateX(-7px);
  }
  35% {
    transform: translateX(6px);
  }
  55% {
    transform: translateX(-4px);
  }
  75% {
    transform: translateX(2px);
  }
}
.u403-eye {
  position: absolute;
  right: 4px;
  top: 50%;
  transform: translateY(-50%);
  width: 40px;
  height: 40px;
  display: grid;
  place-items: center;
  border: 0;
  border-radius: 9px;
  background: none;
  color: var(--ui-muted);
  transition:
    color 0.2s,
    background-color 0.2s;
}
.u403-eye:hover {
  color: var(--color-base-content);
  background: var(--color-base-200);
}
.u403-eye svg {
  width: 20px;
  height: 20px;
  overflow: visible;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.6;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.u403-eye .lid {
  transform-origin: 10px 10px;
  transform: scaleY(0.1);
  transition: transform 0.45s var(--ux-spring);
}
.u403-eye .lash {
  opacity: 1;
  transition:
    opacity 0.2s,
    transform 0.4s var(--ux-spring);
  transform-origin: 10px 10px;
}
.u403-eye[aria-pressed='true'] .lid {
  transform: none;
}
.u403-eye[aria-pressed='true'] .lash {
  opacity: 0;
  transform: translateY(-3px);
}
@media (prefers-reduced-motion: reduce) {
  .u403-pw-wrap.is-shake {
    animation: none;
  }
  .mode-tab,
  .u403-eye,
  .u403-eye .lid,
  .u403-eye .lash {
    transition: none;
  }
}
</style>
