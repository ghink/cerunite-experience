<script setup lang="ts">
import { ApiError, type AccountSession } from '@cerunite/sdk/api'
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
const scope = new AbortController()
/** 每次异步等待后确认设备页仍在使用 */
const isMounted = () => !scope.signal.aborted
onScopeDispose(() => {
  scope.abort()
})

/** 翻页不会清除其他页的选择，只有已退出或确认是本机的会话需要移除 */
function forget(ids: Set<string>) {
  selectedIds.value = selectedIds.value.filter((id) => !ids.has(id))
  failedIds.value = failedIds.value.filter((id) => !ids.has(id))
}
watch(currentSessions, (list) => {
  if (list.length) forget(new Set(list.map((session) => session.id)))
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
  const next = new Set(selectedIds.value)
  const clear = allOthersSelected.value
  for (const session of otherSessions.value) {
    if (clear) next.delete(session.id)
    else next.add(session.id)
  }
  selectedIds.value = [...next]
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
    : t('ui.confirm_device_sign_out', {
        0: deviceName(session.user_agent),
        1: session.ip || t('ui.unknown_ip'),
        2: displayDate(session.created_at),
      })
  if (
    !(await confirm({ title: t('ui.sign_out_device'), message, action: t('ui.sign_out_device') }))
  )
    return
  if (!isMounted()) return

  // 服务端会指明结束的是不是当前会话，据此选择退出账号或只刷新设备列表
  await run(async () => {
    const result = await sdk.call('deleteAccountSessionsById', { params: { id: session.id } })
    if (result.current_session_ended) await completeLogout(result)
    else {
      forget(new Set([session.id]))
      await devices.refresh()
    }
  }, t('ui.device_signed_out'))
}

type BatchAction = 'selected' | 'others' | 'retry'

/** 先读取所有页，再按最新状态排除本机和已经退出的会话 */
async function batchTargets(action: BatchAction) {
  const all = await collectPages<AccountSession>(
    (page) => sdk.call('getAccountSessions', { signal: scope.signal, query: { page } }),
    scope.signal,
  )
  const others = new Set(all.filter((item) => !item.current).map((item) => item.id))
  const obsolete = [...selectedIds.value, ...failedIds.value].filter((id) => !others.has(id))
  forget(new Set(obsolete))
  if (action === 'others') return others
  const keys = action === 'retry' ? failedIds.value : selectedIds.value
  return new Set(keys.filter((id) => others.has(id)))
}

/** 确认框的数量来自同一份跨页清单，后续新登录的设备不会被自动加入 */
async function confirmBatch(action: BatchAction, count: number) {
  const all = action === 'others'
  const label =
    action === 'retry'
      ? t('ui.retry_failed_devices', { 0: count })
      : t('ui.sign_out_selected_devices', { 0: count })
  return confirm({
    title: t('ui.sign_out_other_devices'),
    message: all
      ? t('ui.sign_out_other_devices_confirm', { 0: count })
      : t('ui.sign_out_selected_devices_confirm', { 0: count }),
    action: all ? t('ui.sign_out_other_devices') : label,
    danger: true,
  })
}

/** 只从待处理集合中删除已成功的设备，恢复身份验证时不会重复请求 */
async function endSessions(pending: Set<string>) {
  let firstFailure: unknown
  for (const id of pending) {
    if (!isMounted()) return
    try {
      const result = await sdk.call('deleteAccountSessionsById', { params: { id } })
      pending.delete(id)
      forget(new Set([id]))
      if (result.current_session_ended) {
        await completeLogout(result)
        return
      }
    } catch (failure) {
      if (failure instanceof ApiError && (failure.status === 401 || failure.status === 403)) {
        if (!authenticationRequired(failure) && isMounted()) await devices.refresh()
        throw failure
      }
      firstFailure ??= failure
    }
  }
  return { firstFailure }
}

/** 保留所有页的失败项，并优先展示本次批量操作的结果 */
async function finishBatch(pending: Set<string>, count: number, firstFailure: unknown) {
  if (!isMounted()) return
  const refreshed = await devices.refresh()
  if (!isMounted()) return
  if (!pending.size) {
    if (refreshed) success.value = t('ui.device_signed_out')
    return
  }
  failedIds.value = [...new Set([...failedIds.value, ...pending])]
  selectedIds.value = [...new Set([...selectedIds.value, ...pending])]
  if (pending.size === count) throw firstFailure
  error.value = t('ui.sign_out_other_devices_partial_failure', {
    0: count - pending.size,
    1: pending.size,
  })
}

/** 批量退出在登录中断后复用用户已经确认的设备清单 */
function revokeBatch(action: BatchAction) {
  let pending: Set<string> | undefined
  let count = 0
  return run(async () => {
    if (!pending) {
      const targets = await batchTargets(action)
      if (!isMounted()) return
      count = targets.size
      if (!count) {
        await devices.refresh()
        return
      }
      if (!(await confirmBatch(action, count)) || !isMounted()) return
      pending = targets
    }

    const result = await endSessions(pending)
    if (result) await finishBatch(pending, count, result.firstFailure)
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
      <div
        v-if="total > currentSessions.length || selectedIds.length || failedIds.length"
        class="flex flex-wrap items-center gap-2"
      >
        <button
          v-if="failedIds.length"
          type="button"
          class="btn btn-outline min-h-10 border-warning/50 text-warning sm:btn-sm sm:min-h-0"
          :disabled="busy"
          @click="revokeBatch('retry')"
        >
          {{ t('ui.retry_failed_devices', { 0: failedIds.length }) }}
        </button>
        <button
          v-if="selectedIds.length"
          type="button"
          class="btn btn-outline min-h-10 border-error/40 text-error sm:btn-sm sm:min-h-0"
          :disabled="busy"
          @click="revokeBatch('selected')"
        >
          {{ t('ui.sign_out_selected_devices', { 0: selectedIds.length }) }}
        </button>
        <button
          type="button"
          class="btn btn-outline min-h-10 sm:btn-sm sm:min-h-0"
          :disabled="busy"
          @click="revokeBatch('others')"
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
                t('ui.select_device_for_sign_out', {
                  0: deviceName(session.user_agent),
                  1: session.ip || t('ui.unknown_ip'),
                  2: displayDate(session.created_at),
                })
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
