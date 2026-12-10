<script setup lang="ts">
import type { PlatformIdentity } from '@cerunite/sdk/api'
/** 接收被管理的账号的共享状态 */
const props = defineProps<{ editor: AdminUserEditor }>()
const { t } = useLocale()
const sdk = useCeruniteAPI('admin')
const history = usePagedQuery({
  filters: {},
  clampPage: true,
  /** 读取受管理账号关联的某页身份信息 */
  read: (_filters, page, signal) =>
    sdk.call('getAdminUsersByUidIdentities', {
      signal,
      params: { uid: props.editor.uid },
      query: { page },
    }),
})
const { items, page, total } = history
onMounted(history.start)
const { busy, error, success, mutate } = useAdminUserMutation(() => props.editor)

/** 在确认后移除一个平台身份，并刷新账号 */
function unlink(identity: PlatformIdentity) {
  return mutate(
    {
      title: t('ui.unlink_the_platform_identity'),
      message: t('ui.unlink_this_platform_identity_and_revoke_related_mini_program_logins'),
      action: t('ui.unlink'),
      danger: true,
    },
    (uid) => sdk.call('deleteAdminUsersByUidIdentitiesById', { params: { uid, id: identity.id } }),
    t('ui.platform_identity_unlinked'),
    history.refresh,
  )
}
</script>
<template>
  <section v-if="editor.detail" class="panel p-6">
    <h2 class="section-title">{{ t('ui.platform_identities') }}</h2>
    <p class="muted mt-2 text-xs">
      {{ t('ui.view_the_user_s_linked_mini_program_identities_unlinking_signs') }}
    </p>
    <FormFeedback :error="error" :success="success" />
    <ReadState
      :loading="history.loading.value"
      :loaded="history.loaded.value"
      :error="history.error.value"
      :empty="!items.length"
      :loading-text="t('ui.loading_platform_identities')"
      :empty-text="t('ui.no_platform_identities_linked_yet')"
      @retry="history.retry"
    >
      <div
        v-for="item in items"
        :key="item.id"
        class="mt-5 space-y-3 border-t border-base-300 pt-5"
      >
        <h3 class="text-sm font-medium">
          {{
            item.platform === 'wechat' ? t('ui.wechat_mini_program') : t('ui.alipay_mini_program')
          }}
        </h3>
        <p class="mono break-all text-xs">{{ t('ui.appid_0', { 0: item.app_id }) }}</p>
        <p class="muted text-xs">{{ t('ui.linked_on_0', { 0: displayDate(item.created_at) }) }}</p>
        <button
          type="button"
          class="btn btn-ghost btn-sm text-error"
          :disabled="busy || editor.self || history.loading.value || !!history.error.value"
          @click="unlink(item)"
        >
          {{ t('ui.unlink') }}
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
