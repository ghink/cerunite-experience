<script setup lang="ts">
const { t } = useLocale()
definePageMeta({ middleware: 'admin' })
useHead(() => ({ title: t('ui.dashboard') }))
/** 描述了一个概览部分，可以再次读取其数据 */
interface Section {
  reload: () => Promise<unknown>
}
const statistics = ref<Section | null>(null)
const activity = ref<Section | null>(null)
const services = ref<Section | null>(null)
const refreshing = ref(false)

/** 重新阅读了概述的每一部分，每个部分都报告了自己的失败情况 */
async function refresh() {
  if (refreshing.value) return
  refreshing.value = true
  try {
    const sections = [statistics.value, activity.value, services.value]
    await Promise.all(sections.flatMap((section) => (section ? [section.reload()] : [])))
  } finally {
    refreshing.value = false
  }
}
</script>
<template>
  <div>
    <PageHeading
      eyebrow="ADMIN OVERVIEW"
      :title="t('ui.administration_overview')"
      :description="t('ui.view_user_growth_sign_in_activity_and_recent_events')"
      ><button
        type="button"
        class="btn btn-outline border-base-300 text-xs"
        :disabled="refreshing"
        @click="refresh"
      >
        {{ t('ui.refresh_data') }}
      </button></PageHeading
    >
    <AdminUsageStatistics ref="statistics" />
    <div class="grid gap-6 xl:grid-cols-[1.65fr_1fr]">
      <AdminRecentActivity ref="activity" />
      <AdminServiceSummary ref="services" />
    </div>
  </div>
</template>
