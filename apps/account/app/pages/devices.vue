<script setup lang="ts">
import type { AccountSession } from '@cerunite/sdk/api'
const { t } = useLocale()
const { confirm } = useConfirmation()
const { locationName } = useSessionLocation()
definePageMeta({ middleware: 'auth' })
useHead(() => ({ title: t('ui.devices') }))
const sdk = useCeruniteAPI('account')
const { completeLogout } = useAccount()
const { busy, error, success, run } = useFeedback()
const devices = usePagedQuery({
  filters: {},
  clampPage: true,
  /** 读取账号的活跃会话 */
  read: (_filters, page, signal) => sdk.call('getAccountSessions', { signal, query: { page } }),
})
const { items: sessions, start: load, page, total } = devices
const hasRegion = computed(() => sessions.value.some((session) => locationName(session.location)))
const methods = useTranslated<Record<string, string>>(() => ({
  password: t('ui.password_2'),
  email_code: t('ui.verification_code_2'),
  sms_code: t('ui.verification_code_2'),
  email_link: t('ui.email_link'),
  passkey: t('ui.passkey'),
  totp: t('ui.authenticator_code'),
  recovery_code: t('ui.recovery_codes'),
  wechat: t('ui.wechat_mini_program'),
  alipay: t('ui.alipay_mini_program'),
  delegation: t('ui.administrator_impersonation'),
  'temporary-password': t('ui.temporary_password'),
  'totp-paused': t('ui.temporarily_pause_totp'),
}))

/** 为会话记录的验证方法命名 */
function methodName(value: string) {
  const known = value.split('+').flatMap((method) => (methods[method] ? [methods[method]] : []))
  return known.length ? known.join(' · ') : t('ui.unknown_sign_in_method')
}

onMounted(load)

/** 在确认后结束一个会话，并在当前会话结束时离开账号 */
async function revoke(session: AccountSession) {
  const message = session.current
    ? t('ui.sign_out_of_this_device_other_devices_are_not_affected')
    : t('ui.sign_that_device_out_other_devices_are_not_affected')
  if (
    !(await confirm({ title: t('ui.sign_out_device'), message, action: t('ui.sign_out_device') }))
  )
    return

  // 服务端会指明结束的是不是当前会话，据此选择退出账号或只刷新设备列表
  await run(async () => {
    const result = await sdk.call('deleteAccountSessionsById', { params: { id: session.id } })
    if (result.current_session_ended) await completeLogout(result)
    else await devices.refresh()
  }, t('ui.device_signed_out'))
}

/** 确认后结束账号的每个会话 */
async function revokeAll() {
  const confirmed = await confirm({
    title: t('ui.sign_out_all_devices_2'),
    message: t('ui.this_signs_out_all_devices_including_this_one_and_revokes'),
    action: t('ui.sign_out_everywhere'),
    danger: true,
  })
  if (!confirmed) return
  await run(async () => {
    const result = await sdk.call('postAccountLogoutAll')
    await completeLogout(result)
  })
}

/** 为浏览器识别所属于的设备类型命名 */
function deviceName(ua: string) {
  if (/iPhone|iPad/i.test(ua)) return t('ui.apple_mobile_device')
  if (/Android/i.test(ua)) return t('ui.android_device')
  if (/Windows/i.test(ua)) return t('ui.windows_device')
  if (/Macintosh/i.test(ua)) return t('ui.mac_device')
  if (/Linux/i.test(ua)) return t('ui.linux_device')
  return t('ui.browser_session')
}
</script>
<template>
  <div>
    <PageHeading
      eyebrow="DEVICES & SESSIONS"
      :title="t('ui.devices')"
      :description="t('ui.review_active_sessions_and_remove_devices_you_no_longer_use')"
      ><button
        type="button"
        class="btn btn-outline border-base-300 text-sm text-error"
        :disabled="busy"
        @click="revokeAll"
      >
        {{ t('ui.sign_out_all_devices_2') }}
      </button></PageHeading
    ><FormFeedback :error="error" :success="success" class="mb-5" />
    <section class="panel">
      <ReadState
        class="divide-y divide-base-300"
        :loading="devices.loading.value"
        :loaded="devices.loaded.value"
        :error="devices.error.value"
        :empty="!sessions.length"
        :loading-text="t('ui.loading_devices')"
        :empty-text="t('ui.no_active_devices')"
        @retry="devices.retry"
      >
        <article
          v-for="session in sessions"
          :key="session.id"
          class="flex flex-wrap items-start gap-4 p-6"
        >
          <span class="grid h-12 w-12 place-items-center rounded-xl bg-base-200 text-muted"
            ><AppIcon name="devices" :size="24"
          /></span>
          <div class="min-w-0 flex-1">
            <div class="flex flex-wrap items-center gap-3">
              <h2 class="text-sm font-semibold">{{ deviceName(session.user_agent) }}</h2>
              <span v-if="session.current" class="pill">{{ t('ui.this_device') }}</span
              ><span v-if="session.audience === 'native'" class="pill">{{
                t('ui.mini_program_login')
              }}</span>
              <span v-if="session.audience === 'device'" class="pill">{{
                t('ui.device_sign_in')
              }}</span>
              <span v-if="session.audience === 'impersonation'" class="pill">{{
                t('ui.administrator_impersonation')
              }}</span>
            </div>
            <p class="muted mt-2 text-xs">
              {{ session.ip || t('ui.unknown_ip') }} · {{ methodName(session.method)
              }}{{ session.mfa ? t('ui.two_step_verification_completed') : '' }}
            </p>
            <p v-if="locationName(session.location)" class="muted mt-2 text-xs">
              {{ t('ui.approximate_region_0', { 0: locationName(session.location) }) }}
            </p>
            <p class="muted mt-2 text-xs">
              {{ t('ui.signed_in_on_0', { 0: displayDate(session.created_at) }) }}
            </p>
            <details class="mt-3 text-xs text-muted">
              <summary class="cursor-pointer">{{ t('ui.device_details') }}</summary>
              <p class="mt-2 break-all leading-relaxed">{{ session.user_agent }}</p>
              <p class="mt-1">{{ t('ui.expires_on_0', { 0: displayDate(session.expires_at) }) }}</p>
            </details>
          </div>
          <button
            type="button"
            class="btn btn-ghost btn-sm text-error"
            :disabled="busy"
            @click="revoke(session)"
          >
            {{ t('ui.sign_out_device') }}
          </button>
        </article>
      </ReadState>
      <PageControls
        v-if="devices.hasPrevious.value || devices.hasNext.value"
        :page="page"
        :total="total"
        :previous="devices.hasPrevious.value"
        :next="devices.hasNext.value"
        :busy="busy || devices.loading.value"
        @turn="devices.turn"
      />
    </section>
    <div
      class="mt-6 flex items-start gap-3 rounded-xl border border-base-300 bg-base-200 p-5 text-muted"
    >
      <AppIcon name="shield" class="shrink-0" :size="18" />
      <p class="text-xs leading-relaxed">
        {{ t('ui.unrecognised_device_sign_it_out_now_then_change_your_password') }}
        <span v-if="hasRegion">{{
          t('ui.regions_are_estimated_from_ip_addresses_and_may_reflect_a')
        }}</span>
      </p>
    </div>
  </div>
</template>
