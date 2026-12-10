<script setup lang="ts">
const { t } = useLocale()
const { text: contentText } = useContentText()
const { name: brand } = useBranding()
definePageMeta({ layout: 'auth' })
useHead(() => ({ title: t('ui.application_access') }))
const { user, refresh } = useAccount()
const route = useRoute()
const apiBase = useRuntimeConfig().public.apiBase
const { busy: mutating, error: mutationError, run } = useFeedback()
const request = computed(() => authorisationRequest(route.query.request))
const destination = computed(() => authorisationDestination(request.value, route.query.ui_locales))
const consent = useConsentInteraction(() => request.value, refresh)
const { interaction, loading, restartRequired } = consent
const leaving = ref(false)
let pendingDecision = ''
const busy = computed(
  () => leaving.value || mutating.value || loading.value || destination.value.path === '/device',
)
const error = computed(() => consent.error.value || mutationError.value)
const failed = computed(() => !interaction.value && !busy.value && !!error.value)
const permissions = useRequestedScopes(() => interaction.value?.scopes)
/** 加载授权同意要求，并遵循所选请求的认证目标 */
async function load() {
  // 设备授权交给设备页处理，普通授权继续读取同意请求
  if (destination.value.path === '/device') {
    await navigateTo(destination.value, { replace: true })
    return
  }
  const result = await consent.load(resumeDecision)
  if (!result || (result.authenticated && result.mfa_required)) return
  if (!result.authenticated || result.reauthenticate)
    await navigateTo(
      { path: '/login', query: authorisationQuery(request.value, route.query.ui_locales) },
      { replace: true },
    )
}
/** 重复失败的读取操作，不提供之前决策的结果 */
async function retry() {
  mutationError.value = ''
  pendingDecision = request.value
  await load()
}
onMounted(load)

// 路由中的请求改变时清空上一次的决定，再加载当前请求
watch(
  request,
  () => {
    pendingDecision = ''
    resetDeparture()
    mutationError.value = ''
    void load()
  },
  { flush: 'sync' },
)
/** 清除待处理的浏览器导航 */
function resetDeparture() {
  leaving.value = false
}
/** 在返回到启动重定向的缓存页面后重新验证授权同意 */
function restoreConsent(event: PageTransitionEvent) {
  if (!event.persisted || !leaving.value) return
  resetDeparture()
  void load()
}
onMounted(() => {
  window.addEventListener('pageshow', restoreConsent)
})
onScopeDispose(() => {
  pendingDecision = ''
  if (typeof window !== 'undefined') window.removeEventListener('pageshow', restoreConsent)
})
/** 在浏览器接受后，打开已验证的延续并清除决策 */
function depart(destination: URL) {
  leaving.value = true
  try {
    window.location.assign(destination.href)
    pendingDecision = ''
  } catch (failure) {
    resetDeparture()
    throw failure
  }
}

/** 在签发方确认该记录后，继续之前的决策 */
function resumeDecision(target: string) {
  if (target !== pendingDecision) return
  const destination = new URL('/oidc/resume', oidcNavigationAddress(apiBase))
  destination.searchParams.set('request', target)
  depart(destination)
}

/** 提交用户授权同意决策，并在出现失败后重新评估请求 */
async function decide(accept: boolean) {
  if (busy.value || !interaction.value) return
  let decided = false
  const target = request.value
  await run(async () => {
    pendingDecision = target
    const r = await consent.decide(accept)
    if (!r || !('redirect_uri' in r)) return
    depart(oidcNavigationAddress(r.redirect_uri))
    decided = true
  })
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- 回调可以提交或报告服务器拒绝的情况
  if (!decided && mutationError.value && target === request.value && !restartRequired.value)
    await load()
}
</script>
<template>
  <div>
    <p class="eyebrow mb-4">{{ brand }} · CONNECT</p>
    <div class="mb-6 flex items-center gap-5">
      <BrandMark compact /><span class="text-muted">······</span>
      <ApplicationIdentity
        v-if="interaction"
        :name="interaction.client.name"
        :name-i18n="interaction.client.name_i18n"
        :branding="interaction.client.branding"
      />
    </div>
    <h1 class="text-2xl font-semibold">
      {{
        contentText(
          interaction?.client.branding?.display_name,
          interaction?.client.branding?.display_name_i18n,
        ) ||
        contentText(interaction?.client.name, interaction?.client.name_i18n) ||
        t('ui.application_access')
      }}
    </h1>
    <div v-if="interaction?.dynamic" class="panel mt-4 space-y-2 p-4 text-sm">
      <p class="font-semibold">
        {{ t('ui.this_application_has_not_been_registered_by_the_administrator') }}
      </p>
      <p>{{ t('ui.the_application_provides_its_own_name_check_the_domain_you') }}</p>
      <p class="break-all font-mono font-semibold">{{ interaction.metadata_host }}</p>
      <p class="muted break-all text-xs">{{ interaction.client.client_id }}</p>
    </div>
    <p v-if="interaction" class="muted mb-7 mt-3 text-sm leading-relaxed">
      {{ t('ui.would_like_to_use_your_0_account_to_sign_in', { 0: brand }) }}
    </p>
    <div
      v-if="interaction?.client.branding?.terms_url || interaction?.client.branding?.privacy_url"
      class="mb-5 flex flex-wrap gap-4 text-xs text-primary"
    >
      <a
        v-if="interaction.client.branding.terms_url"
        :href="interaction.client.branding.terms_url"
        target="_blank"
        rel="noopener noreferrer"
        >{{ t('ui.terms_of_service_2') }}</a
      >
      <a
        v-if="interaction.client.branding.privacy_url"
        :href="interaction.client.branding.privacy_url"
        target="_blank"
        rel="noopener noreferrer"
        >{{ t('ui.privacy_policy') }}</a
      >
    </div>
    <InteractionFailure
      v-if="failed"
      class="mt-6"
      :error="error"
      :busy="busy"
      :retryable="!!request && !restartRequired"
      @retry="retry"
    />
    <FormFeedback v-else inline :error="error" class="mb-5" />
    <div
      v-if="user && interaction?.mfa_required && !interaction.device"
      class="panel space-y-4 p-5 text-sm"
    >
      <p>
        {{ t('ui.this_application_requires_two_step_verification_sign_in_again_using') }}
      </p>
      <NuxtLink
        :to="loginDestination(request, undefined, false, route.query.ui_locales)"
        class="btn btn-primary w-full"
        >{{ t('ui.verify_again_to_continue') }}</NuxtLink
      ><NuxtLink
        :to="securityDestination(request, route.query.ui_locales)"
        class="btn btn-outline w-full"
        >{{ t('ui.go_to_personal_security_settings') }}</NuxtLink
      >
    </div>
    <template v-else-if="interaction?.authenticated && !interaction.device"
      ><ul class="mb-6 space-y-5">
        <li v-for="scope in permissions" :key="scope.key" class="flex items-start gap-3">
          <AppIcon name="check" :size="18" class="mt-0.5 shrink-0 text-primary" />
          <div>
            <p class="text-sm font-medium">
              {{ scope.label }}
            </p>
            <p class="muted mt-1 text-xs">
              {{ scope.description }}
            </p>
          </div>
        </li>
      </ul>
      <div class="mb-6 rounded-xl bg-base-200 p-4 text-xs">
        <span class="muted">{{ t('ui.signed_in_account') }}</span>
        <p class="mt-2 font-medium">{{ user?.display_name || user?.email || user?.phone }}</p>
        <p class="mono muted mt-1">{{ user?.uid }}</p>
        <NuxtLink
          :to="loginDestination(request, undefined, false, route.query.ui_locales)"
          class="link mt-3 inline-block text-primary"
        >
          {{ t('ui.use_another_account') }}
        </NuxtLink>
      </div>
      <button
        type="button"
        class="btn btn-primary h-12 w-full"
        :disabled="busy"
        @click="decide(true)"
      >
        <span v-if="busy" class="loading loading-spinner loading-xs" />{{
          t('ui.agree_and_continue')
        }}<AppIcon name="arrow" :size="17" />
      </button>
      <p class="muted mt-6 text-center text-[11px] leading-relaxed">
        {{ t('ui.you_can_revoke_access_at_any_time_in_account_connections') }}
      </p></template
    >
    <p v-else-if="busy" role="status" class="muted text-sm">
      {{ t('ui.checking_authorisation_request') }}
    </p>
    <button
      type="button"
      v-if="interaction?.authenticated && !interaction.device"
      class="btn btn-ghost mt-3 w-full"
      :disabled="busy"
      @click="decide(false)"
    >
      {{ t('ui.cancel_authorisation') }}
    </button>
  </div>
</template>
