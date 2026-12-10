<script setup lang="ts">
import type { ApiResponses, LinkCompletionResult } from '@cerunite/sdk/api'
const { t } = useLocale()
const route = useRoute()
const sdk = useCeruniteAPI('account')
const { completion, finish, resume } = useAuthenticationCompletion()
const { busy, error: formError, success, run } = useFeedback()
const error = computed(() => completion.value?.error ?? formError.value)
const token = ref('')
const unavailable = ref(false)
const info = ref<ApiResponses['postAuthLinkInspect'] | null>(null)
const password = ref('')
const { lengthError, vPasswordValidity } = usePasswordPolicy(password)
const confirmation = ref('')
const mfa = ref('')
const mfaChallenge = ref('')
let active = true
const headings = computed<Record<string, string>>(() => ({
  invite: t('ui.accept_account_invitation'),
  reset: t('ui.reset_sign_in_password'),
}))
const statement = computed(() => {
  const sentences = {
    invite: t('ui.you_are_about_to_create_an_account_for_0_confirm'),
    reset: t('ui.you_are_about_to_set_a_new_password_for_0'),
    login: t('ui.you_are_about_to_sign_in_as_0_confirm_that'),
  }
  const purpose = info.value?.purpose
  const [before = '', after = ''] =
    sentences[purpose === 'invite' || purpose === 'reset' ? purpose : 'login'].split('{0}')
  return { before, after }
})

/** 从地址及其历史记录中提取链接密钥，然后确定该链接的目的 */
async function inspect() {
  if (!token.value) token.value = new URLSearchParams(route.hash.slice(1)).get('token') || ''
  if (route.fullPath !== route.path) {
    const query = authorisationQuery(undefined, route.query.ui_locales)
    await navigateTo(query.ui_locales ? { path: route.path, query } : { path: route.path }, {
      replace: true,
    })
  }
  if (!token.value) throw ErrLinkTokenMissing
  await inspectLink()
}
onMounted(() => run(inspect))

/** 清除链接密钥以及与之关联的所有输入内容 */
function clearSecrets() {
  token.value = ''
  password.value = ''
  confirmation.value = ''
  mfa.value = ''
}

/** 在不消耗资源的情况下读取链接，并在明确拒绝时清空表单 */
async function inspectLink() {
  try {
    const result = await sdk.call('postAuthLinkInspect', { body: { token: token.value } })
    if (active) info.value = result
  } catch (failure) {
    if (active && verificationRejected(failure)) discardLink()
    throw failure
  }
}

/** 标识一种拒绝情况，可能表示链接无法使用或第二个验证因素不正确 */
function verificationRejected(failure: unknown) {
  return failure instanceof ApiError && failure.errorCode === 'authentication_verification'
}

/** 撤销表单并清除其输入的证据 */
function discardLink() {
  unavailable.value = true
  clearSecrets()
}

/** 在要求用户更正第二个验证因素之前，会先重新检查链接是否重置 */
async function reportCompletionFailure(failure: unknown): Promise<never> {
  if (active && verificationRejected(failure)) {
    if (info.value?.purpose === 'reset') await inspectLink()
    else discardLink()
  }
  throw failure
}
onBeforeUnmount(() => {
  active = false
  clearSecrets()
})

/** 打开已确认链接的第二步，或已完成链接的终点 */
async function proceed(result: LinkCompletionResult) {
  if (!active) return
  if (result.mfa_required && result.challenge_id) {
    mfaChallenge.value = result.challenge_id
    return
  }
  mfaChallenge.value = ''
  await finish(
    info.value?.request_id,
    undefined,
    result.password_reset ? 'reset' : 'session',
    route.query.ui_locales,
  )
}

/** 在第二个验证因素被接受后，会在页面上报告会话或导航失败 */
async function completeSecondFactor(result: LinkCompletionResult) {
  await run(() => proceed(result))
}

/** 确认输入的密码和第二个验证因素是否匹配 */
async function submit() {
  // 邮件链接可能已经兑换成功，先恢复后续页面，避免再次提交同一链接
  await run(async () => {
    if (completion.value) return resume()
    const link = info.value
    if (!link || !token.value || mfaChallenge.value) return
    if (link.purpose !== 'login' && password.value !== confirmation.value) throw ErrPasswordMismatch
    const body = { token: token.value, password: password.value, mfa_code: mfa.value }
    const result = await sdk.call('postAuthLinkComplete', { body }).catch(reportCompletionFailure)
    clearSecrets()
    await proceed(result)
  })
}

/** 在第二步被放弃后，返回登录页面处理未处理的请求 */
async function restart() {
  mfaChallenge.value = ''
  await navigateTo(
    loginDestination(info.value?.request_id, undefined, false, route.query.ui_locales),
  )
}
</script>
<template>
  <div class="mx-auto max-w-lg py-10">
    <p class="eyebrow">EMAIL CONFIRMATION</p>
    <h1 class="mt-3 text-3xl font-semibold">
      {{ headings[info?.purpose || ''] || t('ui.confirm_email_sign_in') }}
    </h1>
    <FormFeedback :error="error" :success="success" class="my-5" />
    <SecondFactorStep
      v-if="mfaChallenge"
      class="panel mt-6 p-6"
      :challenge-id="mfaChallenge"
      :complete="completeSecondFactor"
      @restart="restart"
    />
    <button
      v-else-if="completion"
      type="button"
      class="btn btn-primary mt-6 w-full"
      :disabled="busy || completion.busy"
      @click="submit"
    >
      {{ t(completion.busy ? 'ui.loading' : 'ui.try_again') }}
    </button>
    <NuxtLink
      v-else-if="unavailable && info?.purpose === 'reset'"
      class="btn btn-primary mt-6 w-full"
      :to="{ path: '/reset', query: authorisationQuery(info.request_id, route.query.ui_locales) }"
    >
      {{ t('ui.request_another_password_reset_link') }}
    </NuxtLink>
    <p v-else-if="unavailable" class="mt-6">
      {{
        info?.purpose === 'invite'
          ? t('ui.invitation_sign_in_recovery')
          : t('ui.email_link_recovery')
      }}
    </p>
    <button
      v-else-if="!info && token && error"
      type="button"
      class="btn btn-outline mt-6 w-full"
      :disabled="busy"
      @click="run(inspect)"
    >
      {{ t('ui.try_again') }}
    </button>
    <form v-else-if="info" class="panel mt-6 space-y-5 p-6" @submit.prevent="submit">
      <p class="text-sm leading-relaxed">
        {{ statement.before }}<strong class="break-all">{{ info.email }}</strong
        >{{ statement.after }}
      </p>
      <template v-if="info.purpose !== 'login'"
        ><label class="field"
          >{{ t('ui.new_password')
          }}<input
            v-model="password"
            v-password-validity="lengthError"
            class="input"
            type="password"
            autocomplete="new-password"
            required
          /><small v-if="lengthError">{{ lengthError }}</small></label
        ><label class="field"
          >{{ t('ui.confirm_password')
          }}<input
            v-model="confirmation"
            class="input"
            type="password"
            autocomplete="new-password"
            required /></label></template
      ><label v-if="info.purpose === 'reset'" class="field"
        >{{ t('ui.authenticator_code_or_recovery_code')
        }}<input v-model.trim="mfa" class="input mono" autocomplete="one-time-code" /><span
          class="muted text-xs"
          >{{ t('ui.accounts_with_an_authenticator_still_require_two_step_verification_to') }}</span
        ></label
      >
      <p v-if="info.purpose === 'reset'" class="muted text-xs">
        {{ t('ui.a_successful_reset_signs_out_all_devices_and_revokes_application') }}
      </p>
      <button type="submit" class="btn btn-primary w-full" :disabled="busy">
        {{ t('ui.confirm_and_continue') }}
      </button>
    </form>
    <NuxtLink
      :to="loginDestination(info?.request_id, undefined, false, route.query.ui_locales)"
      class="mt-6 block text-center text-sm text-primary"
      >{{ t('ui.back_to_sign_in') }}</NuxtLink
    >
  </div>
</template>
