<script setup lang="ts">
import type { UserMetric } from '@cerunite/sdk/api'
/** 接收一个指标及其变化，并进行对比 */
const props = defineProps<{ metric: UserMetric; comparison?: string }>()
const { locale } = useLocale()
const change = computed(() => {
  const { delta } = props.metric
  const direction = delta > 0 ? '↑' : delta < 0 ? '↓' : '−'
  return `${delta > 0 ? '+' : ''}${delta.toLocaleString(locale.value)} ${direction}`
})
const tone = computed(() => {
  if (props.metric.delta > 0) return 'text-success'
  return props.metric.delta < 0 ? 'text-error' : 'text-base-content/50'
})
</script>
<template>
  <span class="text-sm" :class="tone" :title="comparison">{{ change }}</span>
</template>
