<script setup lang="ts">
import type { AuditRecord } from '@cerunite/sdk/api'
import {
  auditSelection,
  instantFromLocal,
  instantHoursAgo,
  localDateTime,
  unfilteredAudit,
} from '~/utils/auditRecords'
const { t } = useLocale()
definePageMeta({ middleware: 'admin' })
useHead(() => ({ title: t('ui.audit_log') }))
const sdk = useCeruniteAPI('admin')
const { busy, error, run } = useFeedback()
const events = useAuditEvents()
const log = usePagedQuery({
  filters: unfilteredAudit(),
  clampPage: false,
  addressed: true,
  preserveDraft: true,
  /** 读取符合过滤条件的记录中的一页内容 */
  read: (chosen, page, signal) =>
    sdk.call('getAdminAudit', { signal, query: { page, ...auditSelection(chosen) } }),
})
const { draft: filters, items, total, page } = log
const details = ref<{ open: (record: AuditRecord) => void } | null>(null)
const ranges = computed(() => [
  { hours: 1, label: t('ui.last_hour') },
  { hours: 24, label: t('ui.last_24_hours') },
  { hours: 168, label: t('ui.last_7_days') },
])
const from = computed({
  /** 显示浏览器本地时间中的日期部分 */
  get: () => localDateTime(filters.from),
  /** 将所选的结束点存储为临时值 */
  set: (value: string) => (filters.from = instantFromLocal(value)),
})
const to = computed({
  /** 显示该时间段结束的本地时间，以浏览器的时间为准 */
  get: () => localDateTime(filters.to),
  /** 将所选的结束点存储为临时值 */
  set: (value: string) => (filters.to = instantFromLocal(value)),
})
const unlisted = computed(() => {
  const listed = events.groups.value.some((group) =>
    group.events.some((entry) => entry.event === filters.event),
  )
  return filters.event && !listed ? filters.event : ''
})
onMounted(() => {
  void events.load()
  void log.start()
})

/** 列出数小时前的记录，同时保留其他过滤条件 */
function since(hours: number) {
  filters.from = instantHoursAgo(hours)
  filters.to = ''
  return log.search()
}

/** 仅列出将某个账号指定为操作者或对象的记录 */
function only(uid: string) {
  filters.user = uid
  return log.search()
}

/** 将筛选条件匹配的记录保存为电子表格文件 */
async function download() {
  await run(async () => {
    // 导出使用列表已经应用的筛选条件，用户仍在输入的条件要等提交后才生效
    const query = auditSelection(log.filters.value)
    saveFile(await sdk.call('getAdminAuditExport', { query }), 'audit.csv')
  })
}
</script>
<template>
  <div>
    <PageHeading
      eyebrow="AUDIT TRAIL"
      :title="t('ui.audit_log')"
      :description="t('ui.review_account_security_and_administration_events_by_user_and_time')"
      ><button
        type="button"
        class="btn btn-outline text-xs"
        :disabled="busy || !log.loaded.value"
        @click="download"
      >
        {{ t('ui.export_csv') }}
      </button></PageHeading
    ><FormFeedback :error="error" class="mb-5" />
    <section class="panel overflow-hidden">
      <form class="field-grid grid gap-4 p-5 sm:grid-cols-3" @submit.prevent="log.search">
        <label class="field"
          >{{ t('ui.event')
          }}<select v-if="events.loaded.value" v-model="filters.event" class="select h-12">
            <option value="">{{ t('ui.all_events') }}</option>
            <option v-if="unlisted" :value="unlisted">{{ unlisted }}</option>
            <optgroup v-for="group in events.groups.value" :key="group.id" :label="group.label">
              <option v-for="entry in group.events" :key="entry.event" :value="entry.event">
                {{ entry.label }}
              </option>
            </optgroup></select
          ><input
            v-else
            v-model.trim="filters.event"
            class="input"
            :placeholder="t('ui.event_identifier_such_as_auth_login')"
            maxlength="128"
        /></label>
        <label class="field"
          >{{ t('ui.user_uid')
          }}<input v-model.trim="filters.user" class="input" maxlength="128" /></label
        ><label class="field"
          >{{ t('ui.result')
          }}<select v-model="filters.outcome" class="select h-12">
            <option value="">{{ t('ui.all') }}</option>
            <option value="success">{{ t('ui.success') }}</option>
            <option value="failure">{{ t('ui.failed_blocked') }}</option>
          </select></label
        ><label class="field"
          >{{ t('ui.application_id')
          }}<input v-model.trim="filters.client_id" class="input" maxlength="2048" /></label
        ><label class="field"
          >{{ t('ui.from') }}<input v-model="from" type="datetime-local" class="input" /></label
        ><label class="field"
          >{{ t('ui.to') }}<input v-model="to" type="datetime-local" class="input"
        /></label>
        <div class="flex flex-wrap items-center gap-3 sm:col-span-3">
          <button type="submit" class="btn btn-primary" :disabled="log.loading.value">
            {{ t('ui.search') }}
          </button>
          <button
            type="button"
            class="btn btn-ghost"
            :disabled="log.loading.value"
            @click="log.clear"
          >
            {{ t('ui.clear_filters') }}
          </button>
          <button
            type="button"
            class="btn btn-ghost"
            :disabled="log.loading.value"
            @click="log.refresh"
          >
            {{ t('ui.refresh') }}
          </button>
          <span class="muted ml-auto text-xs">{{ t('ui.quick_range') }}</span>
          <button
            v-for="range in ranges"
            :key="range.hours"
            type="button"
            class="btn btn-outline btn-sm"
            :disabled="log.loading.value"
            @click="since(range.hours)"
          >
            {{ range.label }}
          </button>
        </div>
        <p v-if="events.error.value" class="text-xs text-warning sm:col-span-3" role="status">
          {{ t('ui.event_names_are_temporarily_unavailable_the_list_shows_event_identifiers') }}
          <button type="button" class="btn btn-ghost btn-xs" @click="events.load">
            {{ t('ui.reload') }}
          </button>
        </p>
      </form>
      <ReadState
        :loading="log.loading.value"
        :loaded="log.loaded.value"
        :error="log.error.value"
        :empty="!items.length"
        :loading-text="t('ui.loading_events')"
        :empty-text="t('ui.no_matching_events')"
        @retry="log.retry"
      >
        <AuditTable
          :items="items"
          :catalogue="events.groups.value"
          filterable
          @inspect="details?.open($event)"
          @filter="only"
        />
      </ReadState>
      <PageControls
        :page="page"
        :total="total"
        :previous="log.hasPrevious.value"
        :next="log.hasNext.value"
        :busy="log.loading.value"
        @turn="log.turn"
      />
    </section>
    <AuditRecordDetails ref="details" :catalogue="events.groups.value" />
  </div>
</template>
