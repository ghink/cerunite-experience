<script setup lang="ts">
import type { AuditEventGroup, AuditRecord } from '@cerunite/sdk/api'
import { auditActor, auditEventIndex } from '~/utils/auditRecords'
/** 接收记录，包含命名事件的目录，以及判断某一行是否能将列表缩小到单个账号 */
const props = defineProps<{
  items: AuditRecord[]
  catalogue: AuditEventGroup[]
  filterable?: boolean
}>()
/** 请求显示一个完整记录，或者仅列出一个账号的记录 */
const emit = defineEmits<{ inspect: [record: AuditRecord]; filter: [uid: string] }>()
const { t } = useLocale()
const events = computed(() => auditEventIndex(props.catalogue))

/** 为记录的事件命名，或在目录中未找到该标识符时返回其标识符 */
function eventName(record: AuditRecord) {
  return events.value.get(record.event)?.label || record.event
}

/** 列出记录中列为操作者或对象的账号，不重复 */
function accounts(record: AuditRecord) {
  const actor = auditActor(record.actor)
  const named = actor.kind === 'user' ? [actor.id] : []
  if (events.value.get(record.event)?.target === 'user' && record.target) named.push(record.target)
  return [...new Set(named)]
}
</script>
<template>
  <div class="overflow-x-auto">
    <table class="data-table">
      <thead>
        <tr>
          <th>{{ t('ui.time') }}</th>
          <th>{{ t('ui.event') }}</th>
          <th>{{ t('ui.result') }}</th>
          <th>{{ t('ui.actor') }}</th>
          <th>{{ t('ui.target') }}</th>
          <th>{{ t('ui.application') }}</th>
          <th>{{ t('ui.actions') }}</th>
        </tr>
      </thead>
      <tbody>
        <tr
          v-for="item in items"
          :key="item.id"
          :class="item.outcome === 'failure' && 'bg-error-soft'"
        >
          <td class="muted whitespace-nowrap text-xs">{{ displayDate(item.created_at) }}</td>
          <td>
            <span class="block text-sm font-medium">{{ eventName(item) }}</span>
            <span v-if="eventName(item) !== item.event" class="mono muted mt-1 block text-[10px]">{{
              item.event
            }}</span>
          </td>
          <td>
            <span
              class="pill whitespace-nowrap"
              :class="item.outcome === 'failure' && 'pill-danger'"
              >{{ item.outcome === 'failure' ? t('ui.failed_blocked') : t('ui.success') }}</span
            >
          </td>
          <td><AuditParty :value="item.actor" actor /></td>
          <td>
            <AuditParty :value="item.target" :kind="events.get(item.event)?.target" />
          </td>
          <td>
            <NuxtLink
              v-if="item.client_id"
              :to="`/admin/clients/${encodeURIComponent(item.client_id)}`"
              class="mono text-xs text-primary hover:underline"
              >{{ item.client_id }}</NuxtLink
            >
            <span v-else class="text-xs">—</span>
          </td>
          <td class="whitespace-nowrap">
            <button type="button" class="btn btn-ghost btn-xs" @click="emit('inspect', item)">
              {{ t('ui.view') }}
            </button>
            <template v-if="filterable">
              <button
                v-for="uid in accounts(item)"
                :key="uid"
                type="button"
                class="btn btn-ghost btn-xs"
                :title="t('ui.show_only_the_records_of_0', { 0: uid })"
                @click="emit('filter', uid)"
              >
                {{ t('ui.only_this_user') }}
              </button>
            </template>
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>
