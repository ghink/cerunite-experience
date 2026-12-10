<script setup lang="ts">
/** 接收已列出注销通知的应用 */
const props = defineProps<{ clientId: string }>()
const { t, locale } = useLocale()
const sdk = useCeruniteAPI('admin')
const history = usePagedQuery({
  filters: {},
  clampPage: false,
  /** 读取当前应用程序的注销通知中的一页内容 */
  read: (_filters, page, signal) =>
    sdk.call('getAdminClientsByIdLogoutDeliveries', {
      signal,
      params: { id: props.clientId },
      query: { page },
    }),
})
const { items: deliveries, loading, loaded, error } = history
const states: Record<string, string> = useTranslated(() => ({
  pending: t('ui.waiting_to_retry'),
  processing: t('ui.sending'),
  delivered: t('ui.delivered_2'),
  failed: t('ui.delivery_failed'),
  cancelled: t('ui.cancelled_after_configuration_change'),
}))

onMounted(history.start)
watch(
  () => props.clientId,
  () => {
    history.reset()
    void history.start()
  },
)
</script>
<template>
  <section class="panel my-6 space-y-3 p-6">
    <div class="flex items-center justify-between">
      <h2 class="section-title">{{ t('ui.logout_notification_history') }}</h2>
      <button type="button" class="btn btn-sm" :disabled="loading" @click="history.retry">
        {{ t('ui.refresh') }}
      </button>
    </div>
    <p class="muted text-xs">
      {{ t('ui.view_sign_out_notifications_and_their_delivery_status') }}
    </p>
    <ReadState
      :loading="loading"
      :loaded="loaded"
      :error="error"
      :empty="!deliveries.length"
      :loading-text="t('ui.loading')"
      :empty-text="t('ui.no_logout_notifications_yet')"
      @retry="history.retry"
    >
      <ul class="space-y-2 text-sm">
        <li
          v-for="item in deliveries"
          :key="item.id"
          class="flex flex-wrap gap-3 border-b border-base-300 py-2"
        >
          <span>{{ states[item.state] || item.state }}</span
          ><span class="muted">{{ t('ui.attempts_0', { 0: item.attempts }) }}</span
          ><code class="muted text-xs">{{ item.last_result }}</code
          ><time class="muted ml-auto text-xs">{{
            new Date(item.updated_at).toLocaleString(locale)
          }}</time>
        </li>
      </ul>
    </ReadState>
    <PageControls
      v-if="history.hasPrevious.value || history.hasNext.value"
      :page="history.page.value"
      :total="history.total.value"
      :previous="history.hasPrevious.value"
      :next="history.hasNext.value"
      :busy="loading"
      @turn="history.turn"
    />
  </section>
</template>
