<script setup lang="ts">
import type { AuditRecord } from '@cerunite/sdk/api'
/** 接收列出了审计事件的账号 */
const props = defineProps<{ uid: string }>()
const { t } = useLocale()
const sdk = useCeruniteAPI('admin')
const names = useAuditEvents()
const events = usePagedQuery({
  filters: {},
  clampPage: false,
  /** 读取该账号执行的操作或该对象所涉及的事件信息 */
  read: (_filters, page, signal) =>
    sdk.call('getAdminUsersByUidAudit', { signal, params: { uid: props.uid }, query: { page } }),
})
const { items, total, page } = events
const details = ref<{ open: (record: AuditRecord) => void } | null>(null)
onMounted(() => {
  void names.load()
  void events.start()
})
</script>
<template>
  <section class="panel overflow-hidden">
    <div class="flex flex-wrap items-start justify-between gap-4 p-6">
      <div>
        <h2 class="section-title">{{ t('ui.user_events') }}</h2>
        <p class="muted mt-2 text-xs">
          {{ t('ui.audit_events_involving_this_user_as_the_actor_or_target') }}
        </p>
      </div>
      <div class="flex flex-wrap gap-2">
        <NuxtLink
          :to="{ path: '/admin/audit', query: { user: uid } }"
          class="btn btn-outline btn-sm"
          >{{ t('ui.filter_in_the_audit_log') }}</NuxtLink
        >
        <button
          type="button"
          class="btn btn-sm"
          :disabled="events.loading.value"
          @click="events.refresh"
        >
          {{ t('ui.refresh') }}
        </button>
      </div>
    </div>
    <ReadState
      :loading="events.loading.value"
      :loaded="events.loaded.value"
      :error="events.error.value"
      :empty="!items.length"
      :loading-text="t('ui.loading_events')"
      :empty-text="t('ui.no_audit_events_yet_2')"
      @retry="events.retry"
    >
      <AuditTable :items="items" :catalogue="names.groups.value" @inspect="details?.open($event)" />
    </ReadState>
    <PageControls
      :page="page"
      :total="total"
      :previous="events.hasPrevious.value"
      :next="events.hasNext.value"
      :busy="events.loading.value"
      @turn="events.turn"
    />
    <AuditRecordDetails ref="details" :catalogue="names.groups.value" />
  </section>
</template>
