<script setup lang="ts">
import type { AdminInvitation } from '@cerunite/sdk/api'

const { t } = useLocale()
const sdk = useCeruniteAPI('admin')
const { busy, error, success, mutate } = useConfirmedMutation()
const invitations = usePagedQuery({
  filters: {},
  clampPage: true,
  /** 读取一页包含邀请链接的实时邀请信息，但不包括这些链接本身 */
  read: (_filters, page, signal) => sdk.call('getAdminInvitations', { signal, query: { page } }),
})
const { items, total, page, hasPrevious, hasNext, restart } = invitations
const revoked = ref<string[]>([])
const visible = computed(() => items.value.filter((item) => !revoked.value.includes(item.id)))
watch(items, () => {
  revoked.value = []
})
onMounted(invitations.start)

/** 在确认后撤销待处理的邀请，并单独刷新列表 */
async function revoke(invitation: AdminInvitation) {
  // 撤销以列表中这封邀请的标识为准，服务器接受后先记下已撤销项，再刷新列表
  if (invitations.loading.value) return
  await mutate(
    {
      title: t('ui.revoke_invitation_for_0', { 0: invitation.email }),
      message: t('ui.the_recipient_can_no_longer_use_this_invitation_to_create_an_account'),
      action: t('ui.revoke_invitation'),
      danger: true,
    },
    async () => {
      await sdk.call('deleteAdminInvitationsById', { params: { id: invitation.id } })
      revoked.value = [...revoked.value, invitation.id]
    },
    { message: t('ui.invitation_revoked'), refresh: invitations.refresh },
  )
}

/** 在发送新的邀请后重新开始列表 */
defineExpose({ restart })
</script>
<template>
  <section
    class="mt-6 space-y-3 border-t border-base-300 pt-5"
    aria-labelledby="pending-invitations"
  >
    <h2 id="pending-invitations" class="section-title">{{ t('ui.pending_invitations') }}</h2>
    <FormFeedback :error="error" :success="success" />
    <ReadState
      :loading="invitations.loading.value"
      :loaded="invitations.loaded.value"
      :error="invitations.error.value"
      :empty="!visible.length"
      :loading-text="t('ui.loading_pending_invitations')"
      :empty-text="t('ui.no_pending_invitations')"
      @retry="invitations.retry"
    >
      <ul class="divide-y divide-base-300">
        <li
          v-for="invitation in visible"
          :key="invitation.id"
          class="flex flex-wrap items-start justify-between gap-4 py-4"
        >
          <div class="min-w-0 space-y-1">
            <p class="break-all text-sm font-semibold">{{ invitation.email }}</p>
            <p v-if="invitation.display_name" class="break-words text-sm">
              {{ invitation.display_name }}
            </p>
            <p class="muted break-all text-xs">
              {{ t('ui.issued_by_0', { 0: invitation.issued_by || '—' }) }}
            </p>
            <p class="muted text-xs">
              {{ t('ui.issued_on_0', { 0: displayDate(invitation.created_at) }) }}
            </p>
            <p class="muted text-xs">
              {{ t('ui.expires_on_0', { 0: displayDate(invitation.expires_at) }) }}
            </p>
          </div>
          <button
            type="button"
            class="btn btn-outline btn-sm"
            :aria-label="t('ui.revoke_invitation_for_0', { 0: invitation.email })"
            :disabled="busy || invitations.loading.value"
            @click="revoke(invitation)"
          >
            {{ t('ui.revoke_invitation') }}
          </button>
        </li>
      </ul>
    </ReadState>
    <PageControls
      v-if="hasPrevious || hasNext"
      :page="page"
      :total="total"
      :previous="hasPrevious"
      :next="hasNext"
      :busy="busy || invitations.loading.value"
      @turn="invitations.turn"
    />
  </section>
</template>
