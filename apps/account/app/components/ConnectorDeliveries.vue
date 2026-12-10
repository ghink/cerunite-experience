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
const options = useConnectorChoices({ capability: 'webhook' }, () => [
  filters.endpoint_id,
  ...items.value.map((delivery) => delivery.endpoint_id),
])
const { catalogue: directory } = options
const destinations = computed(() =>
  directory.items.value.filter((item) => item.capability === 'webhook'),
)
const outsidePage = computed(
  () => filters.endpoint_id && !destinations.value.some(({ id }) => id === filters.endpoint_id),
)
const kindLabels: Record<string, string> = useTranslated(() => ({
  webhook: t('ui.event_notification'),
  email: t('ui.verification_email'),
  sms: t('ui.verification_sms'),
  security: t('ui.security_notice_email'),
  security_sms: t('ui.security_notice_sms'),
}))
const stateLabels: Record<string, string> = useTranslated(() => ({
  pending: t('ui.pending'),
  processing: t('ui.delivering'),
  delivered: t('ui.delivered'),
  failed: t('ui.failed'),
  cancelled: t('ui.cancelled'),
}))
const resultLabels: Record<string, string> = useTranslated(() => ({
  '': t('ui.not_attempted'),
  accepted: t('ui.accepted_by_service'),
  cancelled: t('ui.cancelled'),
  timeout: t('ui.connection_timed_out'),
  address_blocked: t('ui.address_not_permitted'),
  dns: t('ui.name_resolution_failed'),
  tls: t('ui.secure_connection_failed'),
  connect: t('ui.connection_failed'),
  smtp_rejected: t('ui.mail_server_rejected_delivery'),
  provider_rejected: t('ui.provider_rejected_delivery'),
  invalid_payload: t('ui.invalid_delivery_data'),
  rejected: t('ui.delivery_rejected'),
  rate_limited: t('ui.service_rate_limit_reached'),
  http_3xx: t('ui.service_returned_a_redirect'),
  http_4xx: t('ui.service_rejected_the_request'),
  http_5xx: t('ui.service_temporarily_unavailable'),
  internal: t('ui.internal_processing_failed'),
}))
/** 返回本地化的有界投递结果 */
function resultLabel(value: string) {
  return resultLabels[value] || t('ui.unknown_result')
}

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

/** 报告在失败尝试后，投递是否等待再次尝试 */
function retrying(delivery: Delivery) {
  return delivery.state === 'pending' && delivery.attempts > 0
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
        <h2 class="section-title">{{ t('ui.delivery_records') }}</h2>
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
              :aria-label="t('ui.event_notification_connector')"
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
              <tr v-for="delivery in items" :key="delivery.id">
                <td>
                  {{ kindLabels[delivery.kind] || delivery.kind }}
                  <p v-if="destinationName(delivery)" class="muted mt-1 text-xs">
                    {{ destinationName(delivery) }}
                  </p>
                  <p class="mono mt-1 text-xs">{{ delivery.event_id }}</p>
                </td>
                <td>
                  <span
                    class="pill whitespace-nowrap"
                    :class="{
                      'pill-danger': delivery.state === 'failed',
                      'pill-off': delivery.state === 'cancelled',
                    }"
                    >{{ stateLabels[delivery.state] || delivery.state }}</span
                  >
                </td>
                <td>
                  {{ delivery.attempts }} / {{ resultLabel(delivery.last_result)
                  }}<span v-if="delivery.last_status" class="mono ml-2 text-xs"
                    >HTTP {{ delivery.last_status }}</span
                  >
                  <p v-if="retrying(delivery)" class="muted mt-1 text-xs">
                    {{ t('ui.next_attempt_0', { 0: displayDate(delivery.next_attempt_at) }) }}
                  </p>
                </td>
                <td class="whitespace-nowrap text-xs">{{ displayDate(delivery.created_at) }}</td>
                <td>
                  <button
                    type="button"
                    v-if="delivery.state === 'failed'"
                    class="btn btn-sm"
                    :disabled="busy"
                    @click="retry(delivery)"
                  >
                    {{ t('ui.retry_delivery') }}
                  </button>
                </td>
              </tr>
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
