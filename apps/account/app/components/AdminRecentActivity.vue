<script setup lang="ts">
import type { AuditRecord } from '@cerunite/sdk/api'
import { auditEventIndex } from '~/utils/auditRecords'
const { t } = useLocale()
const sdk = useCeruniteAPI('admin')
const names = useAuditEvents()
const recent = useLatestQuery<AuditRecord[]>([])
const { data: records } = recent
const events = computed(() => auditEventIndex(names.groups.value))

/** 读取最新的审计记录 */
function reload() {
  return recent.load(async (signal) =>
    (await sdk.call('getAdminAudit', { query: { page: 1 }, signal })).items.slice(0, 6),
  )
}
onMounted(() => {
  void names.load()
  void reload()
})
/** 再次读取最新记录的方法 */
defineExpose({ reload })
</script>
<template>
  <section class="panel overflow-hidden">
    <div class="flex items-center justify-between border-b border-base-300 px-6 py-5">
      <h2 class="section-title">{{ t('ui.recent_activity') }}</h2>
      <NuxtLink to="/admin/audit" class="text-xs text-primary">{{ t('ui.view_all') }}</NuxtLink>
    </div>
    <ReadState
      :loading="recent.loading.value"
      :loaded="recent.loaded.value"
      :error="recent.error.value"
      :empty="!records.length"
      :loading-text="t('ui.loading_activity')"
      :empty-text="t('ui.no_audit_events_yet')"
      @retry="reload"
    >
      <div class="divide-y divide-base-300">
        <article v-for="item in records" :key="item.id" class="flex gap-3 px-6 py-4">
          <span
            class="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full"
            :class="item.outcome === 'failure' ? 'bg-error' : 'bg-success'"
            role="img"
            :aria-label="item.outcome === 'failure' ? t('ui.failed_blocked') : t('ui.success')"
          />
          <div class="min-w-0 flex-1">
            <p class="text-xs font-medium">{{ names.label(item.event) }}</p>
            <p class="muted mt-1 truncate text-[10px]">
              <AuditParty :value="item.actor" actor /> →
              <AuditParty :value="item.target" :kind="events.get(item.event)?.target" />
            </p>
          </div>
          <time class="muted shrink-0 text-[10px]">{{ displayDate(item.created_at) }}</time>
        </article>
      </div>
    </ReadState>
  </section>
</template>
