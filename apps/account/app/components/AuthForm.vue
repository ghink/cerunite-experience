<script setup lang="ts">
import type { CaptchaProof, LoginResult } from '@cerunite/sdk/api'
/** 选择页面是否进行登录、注册或恢复账号 */
const props = withDefaults(defineProps<{ mode?: 'login' | 'register' | 'reset' }>(), {
  mode: 'login',
})
const { locale, t } = useLocale()
const { text: contentText } = useContentText()
const { name: brand } = useBranding()
const route = useRoute()
const apiBase = useRuntimeConfig().public.apiBase
const { data: publicConfig } = usePublicConfig()
const { request, next, preserve, binding } = useAuthenticationContext()
const { completion, finish, resume, clear } = useAuthenticationCompletion()
const identifier = ref('')
const captcha = ref<{ verify: (action: string) => Promise<CaptchaProof> } | null>(null)
const form = ref<{ focusIdentifier: () => void } | null>(null)
const application = useApplicationLogin(() => request.value)
let identifierChosen = false
watch(
  [request, () => props.mode],
  () => {
    identifier.value = ''
    identifierChosen = false
  },
  { flush: 'sync' },
)
watch(
  application.interaction,
  (interaction) => {
    if (props.mode === 'login' && request.value && !identifierChosen && interaction?.login_hint) {
      identifier.value = interaction.login_hint
      identifierChosen = true
    }
  },
  { immediate: true },
)

/** 保留访客的编辑或故意清除，以提前通知待处理的标识符提示 */
function editIdentifier(value: string) {
  identifierChosen = true
  identifier.value = value
}
const client = computed(() => application.interaction.value?.client)
const applicationName = computed(() => contentText(client.value?.name, client.value?.name_i18n))
const denialAddress = computed(() =>
  client.value ? oidcDenialAddress(apiBase, request.value, locale.value) : '',
)
const deviceRequest = computed(() => {
  const id = authorisationRequest(request.value)
  return client.value && id.startsWith('device.') ? id : ''
})
const delivery = computed(() => {
  const source = request.value ? application.interaction.value : publicConfig.value
  return source ? (source.message_delivery ?? { email: {}, sms: {} }) : undefined
})
provideAuthenticationActivity()
const flow = useAuthenticationFlow(() => JSON.stringify([props.mode, binding.value]), clear)
const { passwordChangeChallenge, mfaChallenge } = flow

/** 显示更新通知一次，并从当前历史记录项中清除其标志 */
async function showUpdateNotice() {
  if (route.query.updated !== '1') return
  useToasts().show('success', t('ui.account_security_settings_changed_sign_in_again'))
  const query = { ...route.query }
  delete query.updated
  await navigateTo({ path: route.path, query, hash: route.hash }, { replace: true })
}
onMounted(() => watch(() => route.query.updated, showUpdateNotice, { immediate: true }))

const emailLinkAvailable = computed(() => !!delivery.value?.email[props.mode])
const codeLoginAvailable = computed(
  () => !!delivery.value?.email.login || !!delivery.value?.sms.login,
)
const loginMethod = ref<'password' | 'code'>('password')
const showEmailLink = computed(
  () =>
    emailLinkAvailable.value &&
    (props.mode === 'reset' ||
      (props.mode === 'login' && (!codeLoginAvailable.value || loginMethod.value === 'code'))),
)
const registrationClosed = computed(
  () => props.mode === 'register' && !!publicConfig.value && !publicConfig.value.registration,
)
const headings = computed(() => ({
  login: {
    title: t('ui.welcome_back'),
    description: t('ui.sign_in_to_0_to_continue', { 0: brand.value }),
  },
  register: {
    title: t('ui.start_connecting_here'),
    description: t('ui.create_your_0_account_for_a_simpler_digital_life', { 0: brand.value }),
  },
  reset: {
    title: t('ui.recover_your_account'),
    description: t('ui.verify_your_email_or_phone_then_set_a_new_password'),
  },
}))
const title = computed(() => {
  if (completion.value?.kind === 'reset')
    return t('ui.password_reset_sign_in_with_your_new_password')
  if (completion.value) return t('ui.continue_after_signing_in')
  if (passwordChangeChallenge.value) return t('ui.set_a_new_sign_in_password')
  return mfaChallenge.value ? t('ui.one_more_verification_step') : headings.value[props.mode].title
})
const description = computed(() =>
  mfaChallenge.value
    ? t('ui.enter_your_authenticator_code_or_use_a_recovery_code')
    : headings.value[props.mode].description,
)

/** 当实例需要时，返回该操作的人工验证凭证 */
async function captchaToken(action: string) {
  if (!publicConfig.value?.captcha) return undefined
  if (!captcha.value) throw ErrCaptchaUnavailable
  return captcha.value.verify(action)
}

/** 处理已结束的请求，并保留页面以便用户登录账号中心 */
function leaveApplication() {
  const { query } = loginDestination('', next.value)
  return navigateTo({ path: route.path, query }, { replace: true })
}

/** 在身份验证完成后，打开请求的结果步骤或目标 */
async function complete(result: LoginResult) {
  const generation = flow.capture()
  if (flow.advance(result, generation)) return
  await finish(request.value, next.value, 'session', route.query.ui_locales)
}

/** 在密码重置完成后，为原始请求打开登录界面 */
async function completeReset() {
  await finish(request.value, next.value, 'reset', route.query.ui_locales)
}
</script>
<template>
  <div class="ux">
    <ApplicationLoginContext
      :interaction="application.interaction.value"
      :loading="application.loading.value"
      :error="application.error.value"
      :expired="application.expired.value"
      @retry="application.load"
      @leave="leaveApplication"
    />
    <h1 class="text-[28px] font-bold leading-tight tracking-[-0.03em] text-base-content">
      {{ title }}
    </h1>
    <p v-if="!completion" class="muted mb-6 mt-2 text-sm leading-relaxed">
      {{ description }}
    </p>
    <CaptchaCheck
      v-if="publicConfig?.captcha && !completion"
      ref="captcha"
      :config="publicConfig.captcha"
    />
    <template v-if="application.expired.value" />
    <form v-else-if="completion" class="mt-6 space-y-4" @submit.prevent="resume">
      <FormFeedback :error="completion.error" />
      <StepSubmit
        :label="t(completion.busy ? 'ui.loading' : 'ui.try_again')"
        :working="completion.busy"
        :disabled="completion.busy"
      />
      <button
        v-if="completion.error && completion.kind === 'session' && mode === 'login'"
        type="button"
        class="btn btn-ghost w-full"
        @click="flow.restart"
      >
        {{ t('ui.start_sign_in_again') }}
      </button>
    </form>
    <ForcedPasswordChange
      v-else-if="passwordChangeChallenge"
      :challenge-id="passwordChangeChallenge"
      :complete="complete"
      @restart="flow.restart"
    />
    <div v-else-if="registrationClosed" class="panel p-6 text-sm leading-relaxed">
      {{ t('ui.self_service_registration_is_currently_closed') }}
      <NuxtLink :to="{ path: '/login', query: preserve }" class="link ml-1 text-primary">{{
        t('ui.back_to_sign_in')
      }}</NuxtLink>
    </div>
    <template v-else>
      <SecondFactorStep
        v-if="mfaChallenge"
        :challenge-id="mfaChallenge"
        :complete="complete"
        @restart="flow.restart"
      />
      <template v-else>
        <LoginForm
          v-if="mode === 'login'"
          ref="form"
          :identifier="identifier"
          :preference="publicConfig?.login_preference"
          @update:identifier="editIdentifier"
          @update:method="loginMethod = $event"
          :delivery="delivery"
          :captcha="captchaToken"
          :complete="complete"
        />
        <RegistrationForm
          v-else-if="mode === 'register'"
          v-model:identifier="identifier"
          :delivery="delivery"
          :captcha="captchaToken"
          :complete="complete"
        />
        <PasswordResetForm
          v-else
          ref="form"
          v-model:identifier="identifier"
          :delivery="delivery"
          :captcha="captchaToken"
          :complete="completeReset"
        />
        <EmailLinkRequest
          v-if="mode !== 'register' && emailLinkAvailable"
          v-show="showEmailLink"
          :identifier="identifier"
          :purpose="mode === 'reset' ? 'reset' : 'login'"
          :captcha="captchaToken"
          @missing-email="form?.focusIdentifier()"
        />
        <PasskeyLogin v-if="mode === 'login'" :complete="complete" />
      </template>
      <p
        v-if="publicConfig?.terms_url || publicConfig?.privacy_url"
        class="muted mt-5 text-xs lg:hidden"
      >
        {{ t('ui.please_read')
        }}<a
          v-if="publicConfig.terms_url"
          :href="publicConfig.terms_url"
          target="_blank"
          rel="noopener noreferrer"
          class="ml-2 text-primary hover:underline"
          >{{ t('ui.terms_of_service') }}</a
        ><a
          v-if="publicConfig.privacy_url"
          :href="publicConfig.privacy_url"
          target="_blank"
          rel="noopener noreferrer"
          class="ml-2 text-primary hover:underline"
          >{{ t('ui.privacy_policy') }}</a
        >
      </p>
      <div class="mt-6 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div class="muted">
          <template v-if="mode === 'login' && publicConfig?.registration"
            >{{ t('ui.no_account_yet')
            }}<NuxtLink
              :to="{ path: '/register', query: preserve }"
              class="ml-1 font-semibold text-primary hover:underline"
              >{{ t('ui.register_now') }}</NuxtLink
            ></template
          ><NuxtLink
            v-else-if="mode !== 'login'"
            :to="{ path: '/login', query: preserve }"
            class="font-semibold text-primary hover:underline"
            >{{ t('ui.already_have_an_account_sign_in') }}</NuxtLink
          >
        </div>
        <a
          v-if="denialAddress"
          :href="denialAddress"
          class="muted hover:text-base-content hover:underline"
          referrerpolicy="no-referrer"
        >
          {{ t('ui.cancel_and_return_to_0', { 0: applicationName || t('ui.application') }) }}
        </a>
        <NuxtLink
          v-else-if="deviceRequest"
          :to="{
            path: '/device',
            query: authorisationQuery(deviceRequest, route.query.ui_locales),
          }"
          class="muted hover:text-base-content hover:underline"
        >
          {{ t('ui.back_to_the_device_request') }}
        </NuxtLink>
      </div>
    </template>
  </div>
</template>
