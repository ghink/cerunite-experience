<script setup lang="ts">
import type { AdminStatistics } from '@cerunite/sdk/api'
const { locale, t } = useLocale()
const sdk = useCeruniteAPI('admin')
const address = useRouteQuery({ date: '' })
const statistics = useLatestQuery<AdminStatistics | null>(null)
const { data: stats } = statistics
const overview = computed(() => stats.value?.overview)
const requested = ref(address.read().date)
const chosen = ref(requested.value)
const dateRejected = computed(
  () => !!requested.value && statistics.errorCode.value === 'request_invalid',
)
let publishing: { date: string } | undefined
const growth = computed(() => [
  {
    label:
      overview.value?.date === overview.value?.max_date
        ? t('ui.new_users_today')
        : t('ui.new_users_on_this_day'),
    value: overview.value?.new_day,
    comparison: t('ui.compared_with_the_previous_day'),
  },
  {
    label: t('ui.new_users_in_7_days'),
    value: overview.value?.new_week,
    comparison: t('ui.compared_with_the_previous_7_days'),
  },
])
const activity = computed(() => [
  {
    label: t('ui.weekly_active_users'),
    value: overview.value?.wau,
    hint: t('ui.users_who_signed_in_over_the_last_7_days_compared'),
  },
  {
    label: t('ui.monthly_active_users'),
    value: overview.value?.mau,
    hint: t('ui.users_who_signed_in_over_the_last_30_days_compared'),
  },
])

/** 在界面语言中写入一定数量的账号，在账号数量未知时则写入破折号 */
function count(value: number | undefined) {
  return value === undefined ? '—' : value.toLocaleString(locale.value)
}

/** 选择一个报告日期并读取其统计数据 */
function show(date: string) {
  requested.value = date
  chosen.value = date || overview.value?.max_date || ''
  return statistics.load((signal) =>
    sdk.call('getAdminStats', { query: date ? { date } : {}, signal }),
  )
}

/** 在选定的阅读材料发布时，更新表单和地址信息 */
async function publish(current: typeof overview.value) {
  if (!current) return
  chosen.value = current.date
  requested.value = current.date === current.max_date ? '' : current.date

  // 将选中的统计日期写入地址，较早的写入结束时只清除自己的标记
  const write = { date: requested.value }
  publishing = write
  try {
    await address.write(write)
  } finally {
    if (publishing === write) publishing = undefined
  }
}

/** 遵循在统计表单之外选定的报告日期 */
function follow(date: string) {
  if (publishing?.date !== date) void show(date)
}

/** 重复最新的请求报告日期 */
function reload() {
  return show(requested.value)
}

/** 在日期被拒绝后今天再次读取，或重试上次出现的临时故障 */
function recover() {
  return dateRejected.value ? show('') : reload()
}

watch(overview, publish, { flush: 'sync' })
watch(() => address.read().date, follow, { flush: 'sync' })
onMounted(reload)
/** 再次提供读取统计数据的方式 */
defineExpose({ reload })
</script>
<template>
  <ReadState
    :loading="statistics.loading.value"
    :loaded="statistics.loaded.value"
    :error="statistics.error.value"
    :empty="!stats"
    :loading-text="t('ui.loading_data')"
    :empty-text="t('ui.no_statistics_available')"
    :retry-text="dateRejected ? t('ui.view_today') : undefined"
    @retry="recover"
  >
    <div class="mb-6 grid gap-5 sm:grid-cols-3">
      <article class="panel p-6">
        <h2 class="muted text-sm">{{ t('ui.total_users') }}</h2>
        <p class="mt-5 text-3xl font-semibold">{{ count(stats?.users) }}</p>
      </article>
      <article v-for="metric in growth" :key="metric.label" class="panel p-6">
        <h2 class="muted text-sm">{{ metric.label }}</h2>
        <div class="mt-5 flex flex-wrap items-end justify-between gap-3">
          <p class="text-3xl font-semibold">{{ count(metric.value?.count) }}</p>
          <UserMetricChange
            v-if="metric.value"
            :metric="metric.value"
            :comparison="metric.comparison"
          />
        </div>
      </article>
    </div>
    <section class="panel mb-7 p-5 sm:p-7" :aria-busy="statistics.loading.value">
      <div class="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2
            class="section-title"
            :title="t('ui.users_who_signed_in_successfully_on_this_day_counted_once')"
          >
            {{ t('ui.daily_active_users') }}
          </h2>
          <div class="mt-4 flex items-baseline gap-3">
            <span class="text-3xl font-semibold">{{ count(overview?.dau.count) }}</span>
            <UserMetricChange
              v-if="overview"
              :metric="overview.dau"
              :comparison="t('ui.compared_with_the_previous_day')"
            />
          </div>
        </div>
        <label class="field w-full sm:w-56 sm:shrink-0"
          ><span class="text-xs">{{ t('ui.reporting_date_beijing_time') }}</span
          ><input
            v-model="chosen"
            class="input w-full"
            type="date"
            :min="overview?.min_date"
            :max="overview?.max_date"
            :disabled="statistics.loading.value || !overview"
            @change="show(chosen)"
        /></label>
      </div>
      <LoginTrendChart v-if="overview" :curve="overview.curve" />
      <div class="mt-6 grid gap-4 sm:grid-cols-2">
        <article
          v-for="metric in activity"
          :key="metric.label"
          class="rounded-xl border border-base-300 p-5"
          :title="metric.hint"
        >
          <h3 class="text-sm">{{ metric.label }}</h3>
          <div class="mt-4 flex items-baseline justify-between gap-3">
            <span class="text-2xl font-semibold">{{ count(metric.value?.count) }}</span>
            <UserMetricChange v-if="metric.value" :metric="metric.value" />
          </div>
        </article>
      </div>
    </section>
    <div class="mb-7 flex flex-wrap gap-x-8 gap-y-3 text-sm">
      <span
        >{{ t('ui.connected_applications') }}
        <strong class="ml-2">{{ count(stats?.clients) }}</strong></span
      ><span
        >{{ t('ui.active_sessions') }}
        <strong class="ml-2">{{ count(stats?.sessions) }}</strong></span
      >
    </div>
  </ReadState>
</template>
