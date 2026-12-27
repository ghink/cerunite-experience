<script setup lang="ts">
const { t } = useLocale()
const { text: contentText } = useContentText()
const { name: brand } = useBranding()
definePageMeta({ layout: 'auth' })
useHead(() => ({
  title: t('ui.device_sign_in'),
  meta: [{ name: 'referrer', content: 'no-referrer' }],
}))
const sdk = useCeruniteAPI('account')
const route = useRoute()
const { user, refresh } = useAccount()
const { busy: mutating, error: mutationError, run } = useFeedback()
const code = ref('')
const request = computed(() => authorisationRequest(route.query.request))
const confirmed = ref(false)
const consent = useConsentInteraction(() => request.value, refresh)
const { interaction, loading, restartRequired } = consent
const busy = computed(() => mutating.value || loading.value)
const error = computed(() => consent.error.value || mutationError.value)
const failed = computed(() => !!request.value && !interaction.value && !busy.value && !!error.value)
const scopes = useRequestedScopes(() => interaction.value?.scopes)
watch(
  request,
  () => {
    confirmed.value = false
    mutationError.value = ''
    if (request.value) void load()
  },
  { flush: 'sync' },
)
watch(
  () => route.query.user_code,
  () => void takeCode(),
)
onMounted(async () => {
  await takeCode()
  if (request.value) await load()
})
/** 在内存中保存一个预先填充的设备码，并从路由器的历史记录中删除该设备码 */
async function takeCode() {
  const value = route.query.user_code
  if (value === undefined) return
  const entered = typeof value === 'string' ? normaliseDeviceCode(value) : ''
  code.value = entered ? `${entered.slice(0, 4)}-${entered.slice(4)}` : ''
  if (!entered && !request.value) mutationError.value = apiErrorMessage(ErrDeviceCodeInvalid)
  const query = authorisationQuery(request.value, route.query.ui_locales)
  await navigateTo({ path: '/device', query }, { replace: true })
}
/** 移除分隔符并验证设备授权流程颁发的八个字符 */
function normaliseDeviceCode(value: string) {
  const entered = value.replace(/[\s-]/g, '')
  return /^[BCDFGHJKLMNPQRSTVWXZ]{8}$/i.test(entered) ? entered.toUpperCase() : ''
}
/** 读取设备请求或将应用授权同意请求重定向到自己的页面 */
async function load() {
  const destination = authorisationDestination(request.value, route.query.ui_locales)
  if (request.value && destination.path === '/authorize') {
    await navigateTo(destination, { replace: true })
    return
  }
  await consent.load()
}
/** 验证输入的设备授权请求 */
async function claim() {
  if (busy.value) return
  const location = route.fullPath
  const userCode = normaliseDeviceCode(code.value)

  // 用设备码换取授权请求标识，等待期间若已离开当前页面，就结束这次导航
  await run(async () => {
    if (!userCode) throw ErrDeviceCodeInvalid
    const result = await sdk.call('postDeviceClaim', { body: { user_code: userCode } })
    if (route.fullPath !== location) return
    code.value = ''
    await navigateTo(
      { path: '/device', query: authorisationQuery(result.request_id, route.query.ui_locales) },
      { replace: true },
    )
  })
}
/** 提交用户的授权同意决定，并在提交被拒绝后重新评估请求 */
async function decide(accept: boolean) {
  if (busy.value || !interaction.value) return
  let submitted = false
  await run(async () => {
    if (accept && !confirmed.value) throw ErrDeviceConfirmationRequired
    submitted = true
    const result = await consent.decide(accept)
    if (!result || !('status' in result)) return
    confirmed.value = false
  })
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- 决策回调可以在后续失败之前提交请求
  if (submitted && mutationError.value && !restartRequired.value) await load()
}
/** 重复失败的读取操作，不提供之前决策的结果 */
async function retry() {
  mutationError.value = ''
  await load()
}
/** 返回到代码状态，未出现失败请求 */
async function enterAnotherCode() {
  await navigateTo('/device', { replace: true })
}
</script>
<template>
  <div class="ux">
    <p class="eyebrow mb-3" translate="no">{{ brand }} · DEVICE SIGN-IN</p>
    <h1 class="text-[26px] font-bold tracking-tight">
      {{
        contentText(interaction?.client.name, interaction?.client.name_i18n) ||
        t('ui.device_sign_in')
      }}
    </h1>
    <InteractionFailure
      v-if="failed"
      class="mt-6"
      :error="error"
      :busy="busy"
      :retryable="!restartRequired"
      :restart-text="t('ui.enter_a_different_code')"
      @retry="retry"
      @restart="enterAnotherCode"
    />
    <FormFeedback v-else inline :error="error" class="my-5" />
    <form v-if="!request" class="mt-4 space-y-5" @submit.prevent="claim">
      <p class="muted text-sm leading-relaxed">
        {{ t('ui.enter_the_code_shown_on_your_tv_or_command_line') }}
      </p>
      <label class="field"
        >{{ t('ui.device_code')
        }}<input
          v-model.trim="code"
          name="user_code"
          class="input mono text-center text-lg uppercase tracking-[0.2em]"
          maxlength="20"
          autocomplete="off"
          autocapitalize="characters"
          spellcheck="false"
          translate="no"
          required
          placeholder="BCDF-GHJK"
      /></label>
      <button type="submit" class="btn btn-primary h-12 w-full" :disabled="busy">
        {{ t('ui.review_sign_in_request') }}
      </button>
    </form>
    <template v-else-if="interaction">
      <div
        v-if="['approved', 'consumed'].includes(interaction.status || '')"
        class="rounded-2xl border border-success/40 bg-success-soft p-5 text-sm font-medium text-success"
      >
        {{ t('ui.sign_in_approved_return_to_your_device_to_continue') }}
      </div>
      <div v-else-if="interaction.status === 'denied'" class="panel p-5 text-sm">
        {{ t('ui.this_device_sign_in_was_cancelled') }}
      </div>
      <template v-else>
        <p class="muted mt-3 text-sm leading-relaxed">
          {{ t('ui.check_the_code_shown_on_your_device_the_application_name') }}
        </p>
        <p
          class="mono my-5 rounded-2xl border border-base-300 bg-base-200 p-5 text-center text-2xl font-bold tracking-[0.22em]"
          translate="no"
        >
          {{ interaction.user_code }}
        </p>
        <div v-if="!interaction.authenticated" class="space-y-3">
          <NuxtLink
            :to="loginDestination(request, undefined, false, route.query.ui_locales)"
            class="btn btn-primary h-12 w-full"
            >{{ t('ui.sign_in_or_register_with_cerunite') }}</NuxtLink
          >
        </div>
        <div v-else-if="interaction.reauthenticate || interaction.mfa_required" class="space-y-3">
          <p class="text-sm leading-relaxed">
            {{ t('ui.this_action_requires_recent_authentication_and_any_two_step_verification') }}
          </p>
          <NuxtLink
            :to="loginDestination(request, undefined, false, route.query.ui_locales)"
            class="btn btn-primary h-12 w-full"
            >{{ t('ui.verify_again_to_continue') }}</NuxtLink
          >
          <NuxtLink
            :to="securityDestination(request, route.query.ui_locales)"
            class="btn btn-outline w-full"
            >{{ t('ui.manage_passkeys_and_two_step_verification') }}</NuxtLink
          >
          <button type="button" class="btn btn-ghost w-full" :disabled="busy" @click="load">
            {{ t('ui.i_have_verified_refresh_status') }}
          </button>
        </div>
        <div v-else class="space-y-5">
          <div
            class="flex items-center justify-between gap-3 rounded-xl border border-base-300 bg-base-200/70 p-4 text-sm"
          >
            <div class="min-w-0">
              <p class="truncate font-semibold">
                {{ user?.display_name || user?.email || user?.phone }}
              </p>
              <p class="mono muted mt-0.5 text-xs" translate="no">
                {{ t('ui.uid_0', { 0: user?.uid || '—' }) }}
              </p>
            </div>
            <NuxtLink
              :to="loginDestination(request, undefined, false, route.query.ui_locales)"
              class="shrink-0 text-xs font-medium text-primary hover:underline"
            >
              {{ t('ui.use_another_account') }}
            </NuxtLink>
          </div>
          <p class="text-sm font-medium">{{ t('ui.also_allow_this_application_to_access') }}</p>
          <ul
            v-if="scopes.length"
            class="divide-y divide-base-300 rounded-2xl border border-base-300 bg-base-200/40 px-4 text-sm"
          >
            <li v-for="scope in scopes" :key="scope.key" class="py-3">
              <strong class="font-semibold">{{ scope.label }}</strong>
              <p class="muted mt-0.5 text-xs">{{ scope.description }}</p>
            </li>
          </ul>
          <label class="flex cursor-pointer gap-3 text-sm leading-relaxed"
            ><input v-model="confirmed" type="checkbox" class="checkbox checkbox-sm mt-1" />{{
              t('ui.i_am_signing_in_on_this_device_the_codes_match')
            }}</label
          >
          <button
            type="button"
            class="btn btn-primary h-12 w-full"
            :disabled="busy || !confirmed"
            @click="decide(true)"
          >
            {{ t('ui.confirm_sign_in') }}
          </button>
        </div>
        <button
          type="button"
          v-if="interaction.authenticated"
          class="btn btn-ghost mt-3 w-full"
          :disabled="busy"
          @click="decide(false)"
        >
          {{ t('ui.cancel_this_request') }}
        </button>
      </template>
    </template>
    <p v-else-if="loading" role="status" class="muted mt-5 text-sm">
      {{ t('ui.checking_authorisation_request') }}
    </p>
  </div>
</template>
