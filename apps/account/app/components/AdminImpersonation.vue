<script setup lang="ts">
import type { ApplicationSummary, ImpersonationTicket } from '@cerunite/sdk/api'
/** 接收被管理的账号以及该账号是否可以被冒充 */
const props = defineProps<{ uid: string; eligible: boolean }>()
const { t } = useLocale()
const { text: contentText } = useContentText()
const sdk = useCeruniteAPI('admin')
const directory = useApplicationDirectory()
const { busy, error, success, run } = useFeedback()
const { confirm } = useConfirmation()
const catalogue = usePagedQuery({
  filters: { q: '' },
  preserveDraft: true,
  /** 仅读取允许冒充的应用程序 */
  read: ({ q }, page, signal) =>
    directory.read(
      {
        page,
        q: q.trim() || undefined,
        disabled: false,
        allow_impersonation: true,
      },
      signal,
    ),
})
const history = usePagedQuery({
  filters: {},
  clampPage: true,
  /** 读取屏幕上该账号的一页任务信息 */
  read: (_filters, page, signal) =>
    sdk.call('getAdminUsersByUidImpersonations', {
      signal,
      params: { uid: props.uid },
      query: { page },
    }),
})
const { items: applications, draft: filters, total, page } = catalogue
const { items: tickets, total: ticketTotal, page: ticketPage } = history
const clientID = ref(''),
  challenge = ref(''),
  reason = ref(''),
  scopes = ref(['openid'])

// 区分正在签发和已经返回但尚未确认保存的凭据，避免下一次操作覆盖明文
const delivery = useOneTimeCredential()
const { secret: rawTicket, pending: uncollected, clear: clearTicket } = delivery
const ticketTarget = shallowRef<{
  id: string
  uid: string
  clientID: string
  expiresAt: string
} | null>(null)
const now = ref(Date.now())
let timer: ReturnType<typeof setInterval> | undefined
let generation = 0
let active = true
const chosen = shallowRef<ApplicationSummary>()
const onPage = computed(() => applications.value.find((c) => c.client_id === clientID.value))
const selected = computed(
  () => onPage.value ?? (chosen.value?.client_id === clientID.value ? chosen.value : undefined),
)
const options = computed(() =>
  selected.value && !onPage.value ? [selected.value, ...applications.value] : applications.value,
)
const availableScopes = computed(
  () => selected.value?.allowed_scopes.filter((s) => s !== 'offline_access') ?? [],
)
/** 验证工作是否仍属于当前目标 */
function current(expected: number) {
  return active && expected === generation
}

/** 在不清除所选目标的情况下，应用管理员的应用搜索 */
function searchApplications() {
  filters.q = filters.q.trim()
  return catalogue.search()
}

onMounted(() => {
  timer = setInterval(() => {
    now.value = Date.now()
  }, 15000)
  return Promise.all([catalogue.start(), history.start()])
})
watch(
  () => JSON.stringify([props.uid, props.eligible, clientID.value]),
  () => {
    generation++
    clearTicket()
    ticketTarget.value = null
    error.value = ''
    success.value = ''
  },
  { flush: 'sync' },
)
watch(clientID, () => {
  chosen.value = onPage.value
  scopes.value = ['openid']
  challenge.value = ''
})
watch(onPage, (application) => {
  if (application) chosen.value = application
})
watch(
  () => props.uid,
  () => {
    history.reset()
    void history.start()
  },
)
onScopeDispose(() => {
  active = false
  generation++
  ticketTarget.value = null
  clearInterval(timer)
})
/** 为提交的用户和应用创建并显示一张工单 */
async function create() {
  if (busy.value || uncollected.value || !props.eligible) return

  // 将选定的账号、应用和输入的凭证绑定确认
  const expected = generation
  const target = { uid: props.uid, clientID: clientID.value }
  const application = selected.value
  const body = {
    client_id: target.clientID,
    scopes: [...scopes.value],
    code_challenge: challenge.value,
    reason: reason.value,
  }

  const confirmed = await confirm({
    title: t('ui.generate_impersonation_ticket'),
    message: t('ui.confirm_impersonation_issue', {
      0: target.uid,
      1: contentText(application?.name, application?.name_i18n) || target.clientID,
    }),
    action: t('ui.generate_impersonation_ticket'),
    danger: true,
  })

  // 确认对话框关闭后重新核对操作目标，页面已切换时丢弃这次确认
  if (!confirmed || !current(expected)) return

  await run(async () => {
    if (!current(expected) || uncollected.value) return
    try {
      const result = await sdk.call('postAdminUsersByUidImpersonations', {
        params: { uid: target.uid },
        body,
      })
      if (!current(expected) || !delivery.accept(result.subject_token)) return
      const { id, expires_at: expiresAt } = result.impersonation
      ticketTarget.value = { ...target, id, expiresAt }

      // 刷新资源清单，避免重复已完成的工单创建
      await history.restart()
    } catch (failure) {
      if (current(expected)) throw failure
    }
  })
}
/** 仅当是同一张票证时，才撤销所选票证并收回其显示的凭据 */
async function revoke(ticket: ImpersonationTicket) {
  if (busy.value) return
  const expected = generation
  const uid = props.uid
  const confirmed = await confirm({
    title: t('ui.revoke_impersonation_access'),
    message: t('ui.confirm_impersonation_revocation', {
      0: uid,
      1: applicationName(ticket.client_id),
    }),
    action: t('ui.revoke_impersonation_access'),
    danger: true,
  })

  // 确认框关闭后重新核对当前用户，避免把撤销操作应用到后来打开的账号
  if (!confirmed || !current(expected)) return

  await run(async () => {
    if (!current(expected)) return
    await sdk.call('deleteAdminUsersByUidImpersonationsById', { params: { uid, id: ticket.id } })
    if (!current(expected)) return
    if (ticketTarget.value?.id === ticket.id) {
      clearTicket()
      ticketTarget.value = null
    }
    await history.refresh()
  }, t('ui.impersonation_access_revoked'))
}
/** 当前时间记录的工单状态 */
function ticketState(ticket: ImpersonationTicket) {
  if (ticket.revoked_at) return 'revoked'
  if (!ticket.consumed_at) return Date.parse(ticket.expires_at) > now.value ? 'pending' : 'expired'
  const sessionEnd = ticket.session_expires_at ? Date.parse(ticket.session_expires_at) : 0
  return sessionEnd > now.value ? 'active' : 'ended'
}
const stateLabels: Record<ReturnType<typeof ticketState>, string> = useTranslated(() => ({
  revoked: t('ui.revoked'),
  pending: t('ui.awaiting_redemption'),
  expired: t('ui.expired'),
  active: t('ui.in_use'),
  ended: t('ui.ended'),
}))
/** 验证已记录的票据是否仍然可以授予或持有访问权限 */
function revocable(ticket: ImpersonationTicket) {
  return ['pending', 'active'].includes(ticketState(ticket))
}
/** 返回本地化的应用名称 */
function applicationName(id: string) {
  const application = options.value.find((c) => c.client_id === id)
  return contentText(application?.name, application?.name_i18n) || id
}
</script>

<template>
  <section class="panel p-6 space-y-5">
    <h2 class="section-title">{{ t('ui.impersonate_user') }}</h2>
    <p class="muted text-sm">
      {{ t('ui.regular_users_only_requires_recent_two_factor_authentication_and_records') }}
    </p>
    <FormFeedback :error="error" :success="success" />
    <p v-if="!eligible" class="muted text-sm">
      {{ t('ui.this_account_cannot_currently_be_impersonated') }}
    </p>
    <form
      v-if="eligible"
      class="flex flex-wrap items-end gap-3"
      @submit.prevent="searchApplications"
    >
      <label class="field min-w-48 grow">
        {{ t('ui.search_applications_by_name_or_client_id') }}
        <DirectorySearchInput v-model="filters.q" class="input" :disabled="busy || uncollected" />
      </label>
      <button
        type="submit"
        class="btn btn-outline"
        :disabled="busy || catalogue.loading.value || uncollected"
      >
        {{ t('ui.search') }}
      </button>
    </form>
    <form v-if="eligible" class="space-y-4" @submit.prevent="create">
      <label class="field"
        >{{ t('ui.target_application')
        }}<select v-model="clientID" class="select" :disabled="busy || uncollected" required>
          <option value="" disabled>
            {{ t('ui.select_an_application_with_impersonation_enabled') }}
          </option>
          <option v-for="client in options" :key="client.client_id" :value="client.client_id">
            {{ contentText(client.name, client.name_i18n) }}
          </option>
        </select></label
      >
      <ReadState
        :loading="catalogue.loading.value"
        :loaded="catalogue.loaded.value"
        :error="catalogue.error.value"
        :empty="!applications.length"
        :loading-text="t('ui.loading_applications')"
        @retry="catalogue.retry"
      >
        <template #empty>
          <p class="muted text-xs">
            {{
              catalogue.filters.value.q
                ? t('ui.no_matching_applications')
                : t('ui.enable_impersonation_in_application_settings_first')
            }}
          </p>
        </template>
      </ReadState>
      <PageControls
        v-if="catalogue.hasPrevious.value || catalogue.hasNext.value"
        :page="page"
        :total="total"
        :previous="catalogue.hasPrevious.value"
        :next="catalogue.hasNext.value"
        :busy="busy || catalogue.loading.value || uncollected"
        @turn="catalogue.turn"
      />
      <template v-if="selected">
        <label class="field"
          >{{ t('ui.reason_or_support_case_reference')
          }}<input v-model.trim="reason" class="input" required v-bind="codePointLimit(500)"
        /></label>
        <label v-if="selected.kind === 'public'" class="field"
          >{{ t('ui.application_sign_in_confirmation')
          }}<input
            v-model.trim="challenge"
            class="input mono"
            required
            pattern="[A-Za-z0-9_-]{43}"
            maxlength="43"
          /><small>{{
            t('ui.ask_the_application_owner_for_sign_in_confirmation_details_do')
          }}</small></label
        >
        <fieldset>
          <legend class="muted mb-2 text-xs">{{ t('ui.profile_scopes_for_this_access') }}</legend>
          <div class="flex flex-wrap gap-3 text-sm">
            <label v-for="scope in availableScopes" :key="scope"
              ><input
                v-model="scopes"
                type="checkbox"
                :value="scope"
                :disabled="scope === 'openid'"
              />
              {{ scope }}</label
            >
          </div>
        </fieldset>
        <p class="muted text-xs">
          {{ t('ui.generate_a_temporary_access_credential_for_use_in_the_selected') }}
        </p>
        <button type="submit" class="btn btn-primary" :disabled="busy || uncollected">
          {{ t('ui.generate_impersonation_ticket') }}
        </button>
      </template>
    </form>
    <OneTimeSecret
      :value="rawTicket"
      :title="t('ui.save_the_impersonation_ticket')"
      :hint="t('ui.this_ticket_is_shown_only_once_pass_it_directly_to')"
      :label="t('ui.impersonation_ticket')"
      filename="impersonation-ticket.txt"
      @acknowledged="clearTicket"
    >
      <p v-if="ticketTarget" class="muted text-xs">
        {{ t('ui.target_user_0', { 0: ticketTarget.uid }) }} ·
        {{ t('ui.target_application_0', { 0: applicationName(ticketTarget.clientID) }) }}
      </p>
      <p class="muted text-xs">
        {{ t('ui.expires_on_0', { 0: displayDate(ticketTarget?.expiresAt) }) }}
      </p>
    </OneTimeSecret>
    <div class="border-t border-base-300 pt-5 space-y-4">
      <h3 class="text-sm font-semibold">{{ t('ui.impersonation_history') }}</h3>
      <ReadState
        :loading="history.loading.value"
        :loaded="history.loaded.value"
        :error="history.error.value"
        :empty="!tickets.length"
        :loading-text="t('ui.loading_impersonation_records')"
        @retry="history.retry"
      >
        <template #empty>
          <p class="muted text-sm">{{ t('ui.no_impersonation_records') }}</p>
        </template>
        <article
          v-for="ticket in tickets"
          :key="ticket.id"
          class="rounded-xl border border-base-300 p-4 space-y-2"
        >
          <div class="flex items-start justify-between gap-3">
            <p class="text-sm font-medium">{{ applicationName(ticket.client_id) }}</p>
            <span class="pill" :class="!revocable(ticket) && 'pill-off'">{{
              stateLabels[ticketState(ticket)]
            }}</span>
          </div>
          <p class="break-all text-sm">{{ ticket.reason }}</p>
          <p class="muted text-xs">
            {{ t('ui.actor_0', { 0: ticket.actor }) }} · {{ ticket.scopes.join(' ') }}
          </p>
          <p class="muted text-xs">
            {{ displayDate(ticket.created_at) }} · {{ t('ui.ticket_expires')
            }}{{ displayDate(ticket.expires_at) }}
          </p>
          <p v-if="ticket.session_expires_at" class="muted text-xs">
            {{ t('ui.access_expires_on_0', { 0: displayDate(ticket.session_expires_at) }) }}
          </p>
          <button
            v-if="revocable(ticket)"
            type="button"
            class="btn btn-sm"
            :disabled="busy"
            @click="revoke(ticket)"
          >
            {{ t('ui.revoke_impersonation_access') }}
          </button>
        </article>
      </ReadState>
      <PageControls
        v-if="history.hasPrevious.value || history.hasNext.value"
        :page="ticketPage"
        :total="ticketTotal"
        :previous="history.hasPrevious.value"
        :next="history.hasNext.value"
        :busy="busy || history.loading.value"
        @turn="history.turn"
      />
    </div>
  </section>
</template>
