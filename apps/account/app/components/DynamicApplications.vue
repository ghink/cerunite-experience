<script setup lang="ts">
import type { DynamicApplication } from '@cerunite/sdk/api'
const { t } = useLocale()
const sdk = useCeruniteAPI('admin')
const { busy, error, success, mutate } = useConfirmedMutation()
const registry = usePagedQuery({
  filters: {},
  clampPage: true,
  /** 根据元数据文档读取已注册的应用程序的页面内容 */
  read: (_filters, page, signal) => sdk.call('getAdminDynamicClients', { signal, query: { page } }),
})
const { items, total, page } = registry
const clients = computed(() =>
  items.value.map((client) => ({ ...client, ...metadataPresentation(client.metadata) })),
)
onMounted(registry.start)

/** 通过声明的名称或标识符为注册项命名，当它未声明标识符时则使用其标识符 */
function title(client: { name: string; client_id: string }) {
  return client.name || client.client_id
}

/** 在确认后锁定或解锁一个应用，并再次读取显示的页面 */
async function blockClient(client: DynamicApplication & { name: string }) {
  const body = { version: client.version, blocked: !client.blocked }
  await mutate(
    {
      title: t('ui.change_the_dynamic_application_status'),
      message: t('ui.changing_the_blocked_status_of_dynamic_application_0_revokes_existing', {
        0: title(client),
      }),
      action: t('ui.confirm_change'),
      danger: true,
    },
    () => sdk.call('patchAdminDynamicClientsById', { params: { id: client.id }, body }),
    { message: t('ui.dynamic_application_status_updated'), refresh: registry.refresh },
  )
}

/** 在确认后移除已过期的未使用注册信息，并读取仍包含记录的页面 */
async function deleteClient(client: DynamicApplication & { name: string }) {
  // 删除请求带上列表中看到的注册版本，便于服务端识别确认期间发生的变更
  const body = { version: client.version }
  await mutate(
    {
      title: t('ui.delete_the_dynamic_application_registration'),
      message: t('ui.delete_the_expired_registration_for_0_existing_grants_and_blocked', {
        0: title(client),
      }),
      action: t('ui.delete_registration'),
      danger: true,
    },
    () => sdk.call('deleteAdminDynamicClientsById', { params: { id: client.id }, body }),
    {
      message: t('ui.the_expired_dynamic_application_registration_has_been_deleted'),
      refresh: registry.refresh,
    },
  )
}
</script>

<template>
  <section
    v-if="registry.loading.value || total || registry.error.value"
    class="panel mb-5 space-y-5 p-6"
  >
    <h2 class="section-title">{{ t('ui.dynamic_applications') }}</h2>
    <p class="muted text-sm">
      {{ t('ui.review_application_details_and_manage_access_blocking_requires_users_to') }}
    </p>
    <p class="muted text-sm">
      {{ t('ui.expired_registrations_without_consent_or_tokens_can_be_removed_blocked') }}
    </p>
    <FormFeedback :error="error" :success="success" />
    <ReadState
      class="space-y-5"
      :loading="registry.loading.value"
      :loaded="registry.loaded.value"
      :error="registry.error.value"
      :empty="!clients.length"
      :loading-text="t('ui.loading_applications')"
      @retry="registry.retry"
    >
      <article
        v-for="client in clients"
        :key="client.id"
        class="space-y-3 border-t border-base-300 pt-4"
      >
        <div class="flex flex-wrap items-center gap-3">
          <h3 class="font-semibold">{{ title(client) }}</h3>
          <span class="pill" :class="client.blocked && 'pill-off'">{{
            client.blocked
              ? t('ui.blocked')
              : client.invalid
                ? t('ui.awaiting_validation')
                : t('ui.enabled')
          }}</span>
        </div>
        <p class="break-all font-mono text-xs">{{ client.client_id }}</p>
        <p class="muted text-xs">{{ client.scopes.join(' · ') }}</p>
        <p v-for="uri in client.redirects" :key="uri" class="break-all font-mono text-xs">
          {{ uri }}
        </p>
        <div class="flex flex-wrap gap-3">
          <button
            type="button"
            class="btn btn-outline btn-sm"
            :disabled="busy"
            @click="blockClient(client)"
          >
            {{ client.blocked ? t('ui.unblock') : t('ui.block_and_revoke_grants') }}
          </button>
          <button
            v-if="!client.blocked"
            type="button"
            class="btn btn-outline btn-sm"
            :disabled="busy"
            @click="deleteClient(client)"
          >
            {{ t('ui.delete_expired_registration') }}
          </button>
        </div>
      </article>
    </ReadState>
    <PageControls
      v-if="registry.hasPrevious.value || registry.hasNext.value"
      :page="page"
      :total="total"
      :previous="registry.hasPrevious.value"
      :next="registry.hasNext.value"
      :busy="busy || registry.loading.value"
      @turn="registry.turn"
    />
  </section>
</template>
