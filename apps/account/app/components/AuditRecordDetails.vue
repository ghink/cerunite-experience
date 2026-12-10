<script setup lang="ts">
// cspell:ignore dialog
import type { AuditEventGroup, AuditRecord } from '@cerunite/sdk/api'
import { auditChanges, auditContext, auditEventIndex } from '~/utils/auditRecords'
/** 接收包含显示记录事件名称的目录 */
const props = defineProps<{ catalogue: AuditEventGroup[] }>()
const { t } = useLocale()
const text = useAuditText()
const modal = ref<Pick<HTMLDialogElement, 'open' | 'showModal' | 'close'> | null>(null)
const record = ref<AuditRecord | null>(null)
const definition = computed(() =>
  record.value ? auditEventIndex(props.catalogue).get(record.value.event) : undefined,
)
const changes = computed(() => (record.value ? auditChanges(record.value.details) : []))
const context = computed(() => (record.value ? auditContext(record.value.details) : []))

/** 在列表中显示一条记录 */
function open(shown: AuditRecord) {
  record.value = shown
  modal.value?.showModal()
}
/** 展示记录的方法 */
defineExpose({ open })
</script>
<template>
  <AppDialogue ref="modal" labelled-by="audit-record-title">
    <div class="modal-box w-full max-w-2xl">
      <h2 id="audit-record-title" class="section-title">{{ t('ui.event_details') }}</h2>
      <dl v-if="record" class="mt-5 space-y-3 break-all text-sm">
        <div>
          <dt class="muted text-xs">{{ t('ui.event') }}</dt>
          <dd>
            {{ definition?.label || record.event }}
            <span class="pill ml-2" :class="record.outcome === 'failure' && 'pill-danger'">{{
              record.outcome === 'failure' ? t('ui.failed_blocked') : t('ui.success')
            }}</span>
            <span class="mono muted mt-1 block text-xs">{{ record.event }}</span>
          </dd>
        </div>
        <div>
          <dt class="muted text-xs">{{ t('ui.time') }}</dt>
          <dd>{{ displayDate(record.created_at) }}</dd>
        </div>
        <div>
          <dt class="muted text-xs">{{ t('ui.actor') }}</dt>
          <dd><AuditParty :value="record.actor" actor /></dd>
        </div>
        <div>
          <dt class="muted text-xs">{{ t('ui.target') }}</dt>
          <dd><AuditParty :value="record.target" :kind="definition?.target" /></dd>
        </div>
        <div>
          <dt class="muted text-xs">{{ t('ui.application') }}</dt>
          <dd>
            <NuxtLink
              v-if="record.client_id"
              :to="`/admin/clients/${encodeURIComponent(record.client_id)}`"
              class="mono text-xs text-primary hover:underline"
              >{{ record.client_id }}</NuxtLink
            >
            <template v-else>—</template>
          </dd>
        </div>
        <div>
          <dt class="muted text-xs">{{ t('ui.ip_address') }}</dt>
          <dd class="mono text-xs">{{ record.ip || '—' }}</dd>
        </div>
        <div>
          <dt class="muted text-xs">{{ t('ui.request_id') }}</dt>
          <dd class="mono text-xs">{{ record.request_id || '—' }}</dd>
        </div>
        <div>
          <dt class="muted text-xs">{{ t('ui.device') }}</dt>
          <dd>{{ record.user_agent || '—' }}</dd>
        </div>
        <div v-if="changes.length">
          <dt class="muted text-xs">{{ t('ui.changes') }}</dt>
          <dd class="mt-2 overflow-x-auto">
            <table class="table table-sm">
              <thead>
                <tr>
                  <th>{{ t('ui.field') }}</th>
                  <th>{{ t('ui.before') }}</th>
                  <th>{{ t('ui.after') }}</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="change in changes" :key="change.field">
                  <td>{{ text.fieldName(change.field) }}</td>
                  <td>{{ text.valueText(change.before) }}</td>
                  <td>{{ text.valueText(change.after) }}</td>
                </tr>
              </tbody>
            </table>
          </dd>
        </div>
        <div v-for="[key, value] in context" :key="key">
          <dt class="muted text-xs">{{ text.contextName(key) }}</dt>
          <dd>{{ text.valueText(value) }}</dd>
        </div>
      </dl>
      <div class="modal-action">
        <button type="button" class="btn" @click="modal?.close()">{{ t('ui.close') }}</button>
      </div>
    </div>
  </AppDialogue>
</template>
