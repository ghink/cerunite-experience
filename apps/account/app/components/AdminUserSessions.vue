<script setup lang="ts">
import type { AdminSession } from '@cerunite/sdk/api'
/** 接收被管理的账号的共享状态 */
const props = defineProps<{ editor: AdminUserEditor }>()
const { t } = useLocale()
const { locationName } = useSessionLocation()
const sdk = useCeruniteAPI('admin')
const history = usePagedQuery({
  filters: {},
  clampPage: true,
  /** 读取托管账号的所有活跃会话信息 */
  read: (_filters, page, signal) =>
    sdk.call('getAdminUsersByUidSessions', {
      signal,
      params: { uid: props.editor.uid },
      query: { page },
    }),
})
const { items, page, total } = history
const hasRegion = computed(() => items.value.some((session) => locationName(session.location)))
onMounted(history.start)
const { busy, error, success, mutate } = useAdminUserMutation(() => props.editor)
const audiences: Record<string, string> = useTranslated(() => ({
  admin: t('ui.administration_session'),
  native: t('ui.mini_program_login'),
  impersonation: t('ui.administrator_impersonation'),
  device: t('ui.device_sign_in'),
}))

/** 在确认后结束一个会话并刷新账号 */
function revoke(session: AdminSession) {
  return mutate(
    {
      title: t('ui.sign_out_device'),
      message: t('ui.sign_out_this_device_other_devices_are_not_affected'),
      action: t('ui.sign_out_device'),
      danger: true,
    },
    (uid) => sdk.call('deleteAdminUsersByUidSessionsById', { params: { uid, id: session.id } }),
    t('ui.the_session_and_its_access_and_refresh_tokens_have_been'),
    history.refresh,
  )
}

/** 确认后结束账号的每个会话 */
function logoutAll() {
  return mutate(
    {
      title: t('ui.sign_out_all_devices'),
      message: t('ui.sign_this_user_out_of_all_devices_and_revoke_all'),
      action: t('ui.sign_out_all_devices'),
      danger: true,
    },
    (uid) => sdk.call('postAdminUsersByUidLogoutAll', { params: { uid } }),
    t('ui.all_sessions_and_application_tokens_revoked'),
    history.restart,
  )
}
</script>
<template>
  <section v-if="editor.detail" class="panel overflow-hidden">
    <div class="flex flex-wrap items-center justify-between gap-4 p-6">
      <div>
        <h2 class="section-title">{{ t('ui.active_sign_in_sessions') }}</h2>
        <p class="muted mt-2 max-w-xl text-xs">
          {{ t('ui.view_the_user_s_signed_in_devices_and_sign_out') }}
        </p>
      </div>
      <button
        type="button"
        class="btn btn-outline btn-sm"
        :disabled="
          busy ||
          editor.self ||
          editor.refreshing ||
          !!editor.refreshError ||
          !editor.detail.session_count
        "
        @click="logoutAll"
      >
        {{ t('ui.sign_out_all_devices') }}
      </button>
    </div>
    <FormFeedback :error="error" :success="success" class="px-6" />
    <ReadState
      :loading="history.loading.value"
      :loaded="history.loaded.value"
      :error="history.error.value"
      :empty="!items.length"
      :loading-text="t('ui.loading_devices')"
      :empty-text="t('ui.no_active_sessions')"
      @retry="history.retry"
    >
      <div v-for="session in items" :key="session.id" class="border-t border-base-300 p-6">
        <div class="flex items-start justify-between gap-4">
          <div class="min-w-0">
            <p class="text-sm font-medium">
              {{ audiences[session.audience] || t('ui.personal_session') }} · {{ session.method
              }}<span v-if="session.mfa" class="pill ml-2">MFA</span>
            </p>
            <p class="muted mt-2 break-all text-xs">
              {{ session.user_agent || t('ui.unknown_device') }}
            </p>
            <p class="mono muted mt-2 break-all text-[10px]">ID · {{ session.id }}</p>
          </div>
          <button
            type="button"
            class="btn btn-ghost btn-sm shrink-0 text-error"
            :disabled="busy || editor.self || history.loading.value || !!history.error.value"
            @click="revoke(session)"
          >
            {{ t('ui.revoke') }}
          </button>
        </div>
        <dl class="muted mt-4 grid gap-2 text-xs sm:grid-cols-2">
          <div>{{ t('ui.ip_0', { 0: session.ip || '—' }) }}</div>
          <div v-if="locationName(session.location)">
            {{ t('ui.approximate_region_0', { 0: locationName(session.location) }) }}
          </div>
          <div>{{ t('ui.signed_in_0', { 0: displayDate(session.created_at) }) }}</div>
          <div>{{ t('ui.verified_0', { 0: displayDate(session.auth_time) }) }}</div>
          <div>{{ t('ui.expires_0', { 0: displayDate(session.expires_at) }) }}</div>
        </dl>
      </div>
    </ReadState>
    <p v-if="hasRegion" class="muted px-6 pb-5 text-xs">
      {{ t('ui.regions_are_estimated_from_ip_addresses_and_may_reflect_a') }}
    </p>
    <PageControls
      v-if="history.hasPrevious.value || history.hasNext.value"
      :page="page"
      :total="total"
      :previous="history.hasPrevious.value"
      :next="history.hasNext.value"
      :busy="busy || history.loading.value"
      @turn="history.turn"
    />
  </section>
</template>
