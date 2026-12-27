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
const currentSessions = computed(() => sessions.value.filter((session) => session.current))
const otherSessions = computed(() => sessions.value.filter((session) => !session.current))
const selectedIds = ref<string[]>([])
const failedIds = ref<string[]>([])
const allOthersSelected = computed(
  () =>
    otherSessions.value.length > 0 &&
    otherSessions.value.every((session) => selectedIds.value.includes(session.id)),
)
const hasRegion = computed(() => sessions.value.some((session) => locationName(session.location)))
const activePage = ref(true)
/** 报告当前页面是否仍处于挂载状态 */
const isMounted = () => activePage.value
onScopeDispose(() => {
  activePage.value = false
})

watch(otherSessions, (list) => {
  const valid = new Set(list.map((session) => session.id))
  selectedIds.value = selectedIds.value.filter((id) => valid.has(id))
  failedIds.value = failedIds.value.filter((id) => valid.has(id))
})

/** 切换单台其他设备的勾选状态 */
function toggleSelected(id: string) {
  if (selectedIds.value.includes(id)) {
    selectedIds.value = selectedIds.value.filter((item) => item !== id)
  } else {
    selectedIds.value = [...selectedIds.value, id]
  }
}

/** 切换当前页全部其他设备的勾选状态 */
function toggleSelectAll() {
  if (allOthersSelected.value) {
    selectedIds.value = []
    return
  }
  selectedIds.value = otherSessions.value.map((session) => session.id)
}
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
  if (!isMounted()) return

  // 服务端会指明结束的是不是当前会话，据此选择退出账号或只刷新设备列表
  await run(async () => {
    const result = await sdk.call('deleteAccountSessionsById', { params: { id: session.id } })
    if (result.current_session_ended) await completeLogout(result)
    else await devices.refresh()
  }, t('ui.device_signed_out'))
}

/** 批量退出指定设备列表，保留失败项以便精准重试 */
async function revokeBatch(
  targets: AccountSession[],
  dialog: { title: string; message: string; action: string },
) {
  if (!targets.length) return
  const confirmed = await confirm({
    title: dialog.title,
    message: dialog.message,
    action: dialog.action,
    danger: true,
  })
  if (!confirmed || !isMounted()) return
  const remainingIds = new Set(targets.map((session) => session.id))
  await run(async () => {
    let succeeded = 0
    const failedSessions: string[] = []
    let firstFailure: unknown
    const batchTargets = Array.from(remainingIds)
    for (const id of batchTargets) {
      if (!isMounted()) return
      try {
        const result = await sdk.call('deleteAccountSessionsById', { params: { id } })
        remainingIds.delete(id)
        succeeded++
        if (result.current_session_ended) {
          await completeLogout(result)
          return
        }
      } catch (failure) {
        if (failure instanceof ApiError && (failure.status === 401 || failure.status === 403)) {
          if (succeeded > 0 && isMounted() && !authenticationRequired(failure))
            await devices.refresh()
          throw failure
        }
        if (!firstFailure) firstFailure = failure
        failedSessions.push(id)
      }
    }
    if (!isMounted()) return
    const refreshed = await devices.refresh()
    if (!isMounted()) return
    const validIds = new Set(otherSessions.value.map((session) => session.id))
    const survivingFailed = failedSessions.filter((id) => validIds.has(id))
    failedIds.value = survivingFailed
    selectedIds.value = survivingFailed
    if (failedSessions.length === batchTargets.length) {
      throw firstFailure
    }
    if (failedSessions.length > 0) {
      error.value = t('ui.sign_out_other_devices_partial_failure', {
        0: succeeded,
        1: failedSessions.length,
      })
      return
    }
    if (refreshed) success.value = t('ui.device_signed_out')
  })
}

/** 退出当前页除本机以外的其他设备 */
function revokeOthers() {
  return revokeBatch(otherSessions.value, {
    title: t('ui.sign_out_other_devices'),
    message: t('ui.sign_out_other_devices_confirm', { 0: otherSessions.value.length }),
    action: t('ui.sign_out_other_devices'),
  })
}

/** 退出用户手动勾选的其他设备 */
function revokeSelected() {
  const targets = otherSessions.value.filter((session) => selectedIds.value.includes(session.id))
  return revokeBatch(targets, {
    title: t('ui.sign_out_other_devices'),
    message: t('ui.sign_out_selected_devices_confirm', { 0: targets.length }),
    action: t('ui.sign_out_selected_devices', { 0: targets.length }),
  })
}

/** 仅重试上次批量退出中失败的设备 */
function retryFailed() {
  const targets = otherSessions.value.filter((session) => failedIds.value.includes(session.id))
  return revokeBatch(targets, {
    title: t('ui.sign_out_other_devices'),
    message: t('ui.sign_out_selected_devices_confirm', { 0: targets.length }),
    action: t('ui.retry_failed_devices', { 0: targets.length }),
  })
}

/** 确认后结束账号的每个会话 */
async function revokeAll() {
  const confirmed = await confirm({
    title: t('ui.sign_out_all_devices_2'),
    message: t('ui.this_signs_out_all_devices_including_this_one_and_revokes'),
    action: t('ui.sign_out_everywhere'),
    phrase: t('ui.sign_out_everywhere'),
    phraseLabel: t('ui.enter_the_following_text_to_confirm'),
    danger: true,
  })
  if (!confirmed || !isMounted()) return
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

/** 根据 User-Agent 匹配设备图标 */
function deviceIcon(ua: string) {
  if (/iPhone|iPad|Android|Mobile/i.test(ua)) return 'phone'
  if (/Macintosh|Windows|Linux/i.test(ua)) return 'laptop'
  return 'devices'
}
</script>
<template>
  <div class="space-y-6">
    <PageHeading
      eyebrow="DEVICES & SESSIONS"
      :title="t('ui.devices')"
      :description="t('ui.review_active_sessions_and_remove_devices_you_no_longer_use')"
    >
      <div v-if="otherSessions.length" class="flex flex-wrap items-center gap-2">
        <button
          v-if="failedIds.length"
          type="button"
          class="btn btn-outline min-h-10 border-warning/50 text-warning sm:btn-sm sm:min-h-0"
          :disabled="busy"
          @click="retryFailed"
        >
          {{ t('ui.retry_failed_devices', { 0: failedIds.length }) }}
        </button>
        <button
          v-if="selectedIds.length"
          type="button"
          class="btn btn-outline min-h-10 border-error/40 text-error sm:btn-sm sm:min-h-0"
          :disabled="busy"
          @click="revokeSelected"
        >
          {{ t('ui.sign_out_selected_devices', { 0: selectedIds.length }) }}
        </button>
        <button
          type="button"
          class="btn btn-outline min-h-10 sm:btn-sm sm:min-h-0"
          :disabled="busy"
          @click="revokeOthers"
        >
          {{ t('ui.sign_out_other_devices') }}
        </button>
      </div>
    </PageHeading>
    <FormFeedback :error="error" :success="success" />

    <section class="panel overflow-hidden">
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
        <h2
          v-if="currentSessions.length"
          class="bg-base-200/50 px-6 py-2.5 text-xs font-semibold tracking-normal text-muted"
        >
          {{ t('ui.this_device') }}
        </h2>
        <article
          v-for="session in currentSessions"
          :key="session.id"
          class="flex flex-wrap items-start gap-4 p-5 sm:px-6"
        >
          <span
            class="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"
          >
            <AppIcon :name="deviceIcon(session.user_agent)" :size="22" />
          </span>
          <div class="min-w-0 flex-1">
            <div class="flex flex-wrap items-center gap-2.5">
              <h3 class="text-sm font-semibold tracking-normal">
                {{ deviceName(session.user_agent) }}
              </h3>
              <span class="pill">{{ t('ui.this_device') }}</span>
              <span v-if="session.audience === 'native'" class="pill-muted">{{
                t('ui.mini_program_login')
              }}</span>
              <span v-if="session.audience === 'device'" class="pill-muted">{{
                t('ui.device_sign_in')
              }}</span>
              <span v-if="session.audience === 'impersonation'" class="pill pill-warn">{{
                t('ui.administrator_impersonation')
              }}</span>
            </div>
            <p class="muted mt-1.5 text-xs">
              <span class="mono" translate="no">{{ session.ip || t('ui.unknown_ip') }}</span> ·
              {{ methodName(session.method)
              }}{{ session.mfa ? t('ui.two_step_verification_completed') : '' }}
            </p>
            <p v-if="locationName(session.location)" class="muted mt-1 text-xs">
              {{ t('ui.approximate_region_0', { 0: locationName(session.location) }) }}
            </p>
            <p class="muted mt-1 text-xs tabular-nums">
              {{ t('ui.signed_in_on_0', { 0: displayDate(session.created_at) }) }}
            </p>
            <details class="mt-2.5 text-xs text-muted">
              <summary class="cursor-pointer">{{ t('ui.device_details') }}</summary>
              <p class="mt-2 break-all leading-relaxed">{{ session.user_agent }}</p>
              <p class="mt-1 tabular-nums">
                {{ t('ui.expires_on_0', { 0: displayDate(session.expires_at) }) }}
              </p>
            </details>
          </div>
          <button
            type="button"
            class="btn btn-ghost min-h-10 text-error sm:btn-sm sm:min-h-0"
            :disabled="busy"
            @click="revoke(session)"
          >
            {{ t('ui.sign_out_device') }}
          </button>
        </article>

        <div
          v-if="otherSessions.length"
          class="flex flex-wrap items-center gap-3 bg-base-200/50 px-5 py-2.5 sm:px-6"
        >
          <label
            class="-ml-2.5 inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center sm:ml-0 sm:min-h-0 sm:min-w-0"
          >
            <input
              type="checkbox"
              class="checkbox checkbox-sm"
              :checked="allOthersSelected"
              :aria-label="t('ui.select_all_other_devices')"
              :disabled="busy"
              @change="toggleSelectAll"
            />
          </label>
          <h2 class="text-xs font-semibold tracking-normal text-muted">
            {{ t('ui.other_active_sessions', { 0: otherSessions.length }) }}
          </h2>
        </div>
        <article
          v-for="session in otherSessions"
          :key="session.id"
          class="flex flex-wrap items-start gap-4 p-5 sm:px-6"
        >
          <label
            class="-ml-2.5 inline-flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center sm:ml-0 sm:mt-3 sm:min-h-0 sm:min-w-0"
          >
            <input
              type="checkbox"
              class="checkbox checkbox-sm"
              :checked="selectedIds.includes(session.id)"
              :aria-label="
                t('ui.select_device_for_sign_out', { 0: deviceName(session.user_agent) })
              "
              :disabled="busy"
              @change="toggleSelected(session.id)"
            />
          </label>
          <span
            class="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-base-200 text-muted"
          >
            <AppIcon :name="deviceIcon(session.user_agent)" :size="22" />
          </span>
          <div class="min-w-0 flex-1">
            <div class="flex flex-wrap items-center gap-2.5">
              <h3 class="text-sm font-semibold tracking-normal">
                {{ deviceName(session.user_agent) }}
              </h3>
              <span v-if="session.audience === 'native'" class="pill-muted">{{
                t('ui.mini_program_login')
              }}</span>
              <span v-if="session.audience === 'device'" class="pill-muted">{{
                t('ui.device_sign_in')
              }}</span>
              <span v-if="session.audience === 'impersonation'" class="pill pill-warn">{{
                t('ui.administrator_impersonation')
              }}</span>
            </div>
            <p class="muted mt-1.5 text-xs">
              <span class="mono" translate="no">{{ session.ip || t('ui.unknown_ip') }}</span> ·
              {{ methodName(session.method)
              }}{{ session.mfa ? t('ui.two_step_verification_completed') : '' }}
            </p>
            <p v-if="locationName(session.location)" class="muted mt-1 text-xs">
              {{ t('ui.approximate_region_0', { 0: locationName(session.location) }) }}
            </p>
            <p class="muted mt-1 text-xs tabular-nums">
              {{ t('ui.signed_in_on_0', { 0: displayDate(session.created_at) }) }}
            </p>
            <details class="mt-2.5 text-xs text-muted">
              <summary class="cursor-pointer">{{ t('ui.device_details') }}</summary>
              <p class="mt-2 break-all leading-relaxed">{{ session.user_agent }}</p>
              <p class="mt-1 tabular-nums">
                {{ t('ui.expires_on_0', { 0: displayDate(session.expires_at) }) }}
              </p>
            </details>
          </div>
          <button
            type="button"
            class="btn btn-ghost min-h-10 text-error sm:btn-sm sm:min-h-0"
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

    <section
      class="panel flex flex-wrap items-center justify-between gap-4 border-error/30 p-5 sm:px-6"
    >
      <div class="min-w-0 flex-1">
        <h2 class="text-sm font-semibold text-error">{{ t('ui.sign_out_all_devices_2') }}</h2>
        <p class="muted mt-1 text-xs leading-relaxed">
          {{ t('ui.unrecognised_device_sign_it_out_now_then_change_your_password') }}
          <span v-if="hasRegion">
            {{ t('ui.regions_are_estimated_from_ip_addresses_and_may_reflect_a') }}
          </span>
        </p>
      </div>
      <button
        type="button"
        class="btn btn-outline min-h-10 border-error/40 text-error sm:btn-sm sm:min-h-0"
        :disabled="busy"
        @click="revokeAll"
      >
        {{ t('ui.sign_out_all_devices_2') }}
      </button>
    </section>
  </div>
</template>
