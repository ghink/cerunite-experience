<script setup lang="ts">
import type { Delivery } from '@cerunite/sdk/api'
/** 接收要优先列出的目标 */
const props = defineProps<{ endpoint?: string }>()
const { t } = useLocale()
const sdk = useCeruniteAPI('admin')
const { busy, error, success, run } = useFeedback()
const deliveries = usePagedQuery({
  filters: { state: '', endpoint_id: '' },
  /** 读取选定状态下的交付内容，并发送到选定的目的地 */
  read: (filters, page, signal) =>
    sdk.call('getAdminDeliveries', {
      signal,
      query: {
        page,
        state: filters.state || undefined,
        endpoint_id: filters.endpoint_id || undefined,
      },
    }),
})
const { draft: filters, items, total, page } = deliveries
const options = useConnectorChoices({}, () => [
  filters.endpoint_id,
  ...items.value.map((delivery) => delivery.endpoint_id),
])
const { catalogue: directory } = options
const destinations = computed(() =>
  directory.items.value.filter((item) => ['email', 'sms', 'webhook'].includes(item.capability)),
)
const outsidePage = computed(
  () => filters.endpoint_id && !destinations.value.some(({ id }) => id === filters.endpoint_id),
)
const stateLabels: Record<string, string> = useTranslated(() => ({
  pending: t('ui.pending'),
  processing: t('ui.delivering'),
  delivered: t('ui.delivered'),
  failed: t('ui.failed'),
  cancelled: t('ui.cancelled'),
}))
/** 当投递记录时，将连接器命名为要发送投递的内容 */
function destinationName(delivery: Delivery) {
  if (!delivery.endpoint_id) return ''
  return connectorName(delivery.endpoint_id)
}

/** 命名已知的目标或识别已删除记录的目标 */
function connectorName(id: string) {
  const connector = options.find(id)
  return connector?.name || (options.references.loaded.value ? t('ui.deleted_connector') : id)
}

/** 列出到达目的地的投递内容，包括父级名称，或所有投递内容 */
async function start() {
  filters.endpoint_id = props.endpoint || ''
  await Promise.all([deliveries.search(), directory.start()])
  await options.resolve()
}
onMounted(start)

/** 重新排队处理失败的投递，并再次读取显示的页面 */
async function retry(delivery: Delivery) {
  await run(async () => {
    await sdk.call('postAdminDeliveriesByIdRetry', { params: { id: String(delivery.id) } })
    await deliveries.refresh()
  }, t('ui.queued_again'))
}
</script>
<template>
  <div>
    <FormFeedback :error="error" :success="success" class="mb-5" />
    <section class="panel overflow-hidden">
      <div class="flex flex-wrap items-center justify-between gap-3 p-6">
        <div>
          <h2 class="section-title">{{ t('ui.delivery_records') }}</h2>
          <p class="muted mt-1 text-xs">{{ t('ui.delivery_acceptance_hint') }}</p>
        </div>
        <div class="flex flex-wrap gap-2">
          <div class="w-44 max-w-full">
            <select
              v-model="filters.state"
              class="select"
              :aria-label="t('ui.delivery_status')"
              @change="deliveries.search"
            >
              <option value="">{{ t('ui.all_statuses') }}</option>
              <option v-for="(label, state) in stateLabels" :key="state" :value="state">
                {{ label }}
              </option>
            </select>
          </div>
          <div v-if="directory.loaded.value || filters.endpoint_id" class="w-52 max-w-full">
            <select
              v-model="filters.endpoint_id"
              class="select"
              :aria-label="t('ui.delivery_connector')"
              @change="deliveries.search"
            >
              <option value="">{{ t('ui.all_connectors') }}</option>
              <option v-if="outsidePage" :value="filters.endpoint_id">
                {{ connectorName(filters.endpoint_id) }}
              </option>
              <option v-for="connector in destinations" :key="connector.id" :value="connector.id">
                {{ connector.name }}
              </option>
            </select>
          </div>
          <button
            type="button"
            class="btn h-12"
            :disabled="busy || deliveries.loading.value"
            @click="deliveries.refresh"
          >
            {{ t('ui.refresh') }}
          </button>
        </div>
      </div>
      <ReadState
        class="px-6 pb-4"
        :loading="directory.loading.value"
        :loaded="directory.loaded.value"
        :error="directory.error.value"
        :empty="false"
        :loading-text="t('ui.loading_connectors')"
        @retry="directory.retry"
      >
        <div class="flex flex-wrap items-end gap-3">
          <label class="field grow">
            {{ t('ui.search_connectors') }}
            <DirectorySearchInput
              v-model="directory.draft.q"
              class="input"
              @keydown.enter.prevent="directory.search"
            />
          </label>
          <button
            type="button"
            class="btn btn-outline"
            :disabled="directory.loading.value"
            @click="directory.search"
          >
            {{ t('ui.search') }}
          </button>
        </div>
        <PageControls
          v-if="directory.hasPrevious.value || directory.hasNext.value"
          :page="directory.page.value"
          :total="directory.total.value"
          :previous="directory.hasPrevious.value"
          :next="directory.hasNext.value"
          :busy="directory.loading.value"
          @turn="directory.turn"
        />
      </ReadState>
      <ReadState
        :loading="deliveries.loading.value"
        :loaded="deliveries.loaded.value"
        :error="deliveries.error.value"
        :empty="!items.length"
        :loading-text="t('ui.loading_2')"
        :empty-text="t('ui.no_delivery_records_yet')"
        @retry="deliveries.retry"
      >
        <div class="overflow-x-auto">
          <table class="data-table">
            <thead>
              <tr>
                <th>{{ t('ui.type_event_id') }}</th>
                <th>{{ t('ui.status') }}</th>
                <th>{{ t('ui.attempts_delivery_result') }}</th>
                <th>{{ t('ui.time') }}</th>
                <th>{{ t('ui.actions') }}</th>
              </tr>
            </thead>
            <tbody>
              <DeliveryHistoryRow
                v-for="delivery in items"
                :key="delivery.id"
                :delivery="delivery"
                :destination-name="destinationName(delivery)"
                :state-label="stateLabels[delivery.state] || delivery.state"
                :busy="busy"
                @retry="retry"
              />
            </tbody>
          </table>
        </div>
      </ReadState>
      <PageControls
        :page="page"
        :total="total"
        :previous="deliveries.hasPrevious.value"
        :next="deliveries.hasNext.value"
        :busy="busy || deliveries.loading.value"
        @turn="deliveries.turn"
      />
    </section>
  </div>
</template>
