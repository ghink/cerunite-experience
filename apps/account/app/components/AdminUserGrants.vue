<script setup lang="ts">
import type { AccountApplication } from '@cerunite/sdk/api'
/** 接收被管理的账号的共享状态 */
const props = defineProps<{ editor: AdminUserEditor }>()
const { t } = useLocale()
const sdk = useCeruniteAPI('admin')
const history = usePagedQuery({
  filters: {},
  clampPage: true,
  /** 读取托管账号的应用授权中的一页内容 */
  read: (_filters, page, signal) =>
    sdk.call('getAdminUsersByUidApps', {
      signal,
      params: { uid: props.editor.uid },
      query: { page },
    }),
})
const { items, page, total } = history
onMounted(history.start)
const { busy, error, success, mutate } = useAdminUserMutation(() => props.editor)
const scopeName = useScopeNames()

/** 在确认后撤销某个应用持有的访问权限，并刷新账号信息 */
function revoke(grant: AccountApplication) {
  return mutate(
    {
      title: t('ui.revoke_access_for_0', { 0: grant.name }),
      message: t('ui.revoke_this_application_s_access_and_tokens'),
      action: t('ui.revoke_access'),
      danger: true,
    },
    (uid) => sdk.call('deleteAdminUsersByUidAppsById', { params: { uid, id: grant.client_id } }),
    t('ui.application_access_revoked'),
    history.refresh,
  )
}
</script>
<template>
  <section v-if="editor.detail" class="panel p-6">
    <h2 class="section-title">{{ t('ui.authorised_applications') }}</h2>
    <p class="muted mt-2 text-xs">
      {{ t('ui.after_revocation_the_user_must_authorise_again_to_use_this') }}
    </p>
    <FormFeedback :error="error" :success="success" />
    <ReadState
      :loading="history.loading.value"
      :loaded="history.loaded.value"
      :error="history.error.value"
      :empty="!items.length"
      :loading-text="t('ui.loading_application_access')"
      :empty-text="t('ui.no_applications_authorised_yet')"
      @retry="history.retry"
    >
      <div
        v-for="grant in items"
        :key="grant.client_id"
        class="mt-5 flex items-start justify-between gap-4 border-t border-base-300 pt-5"
      >
        <div class="min-w-0">
          <h3 class="text-sm font-medium">{{ grant.name }}</h3>
          <p class="mono muted mt-1 break-all text-[10px]">{{ grant.client_id }}</p>
          <ul class="muted mt-3 flex flex-wrap gap-2 text-xs">
            <li v-for="scope in grant.scopes" :key="scope" class="badge badge-ghost">
              {{ scopeName(scope) }}
            </li>
          </ul>
          <p class="muted mt-2 text-xs">
            {{ t('ui.authorised_on_0', { 0: displayDate(grant.created_at) }) }}
          </p>
        </div>
        <button
          type="button"
          class="btn btn-ghost btn-sm shrink-0 text-error"
          :disabled="busy || history.loading.value || !!history.error.value"
          @click="revoke(grant)"
        >
          {{ t('ui.revoke_access') }}
        </button>
      </div>
    </ReadState>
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
