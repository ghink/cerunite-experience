<script setup lang="ts">
/** 接收显示的页面、匹配记录的数量、存在的邻居以及分页是否不可用 */
const props = defineProps<{
  page: number
  total: number
  previous: boolean
  next: boolean
  busy?: boolean
  summary?: string
}>()
/** 请求移动若干页 */
const emit = defineEmits<{ turn: [delta: number] }>()
const { t, locale } = useLocale()
const position = computed(
  () =>
    props.summary ||
    t('ui.0_records_page_1', { 0: props.total.toLocaleString(locale.value), 1: props.page }),
)
</script>
<template>
  <div class="flex flex-wrap items-center justify-between gap-3 p-5">
    <span class="muted text-xs">{{ position }}</span>
    <div class="flex gap-2">
      <button
        type="button"
        class="btn btn-outline btn-sm"
        :disabled="busy || !previous"
        @click="emit('turn', -1)"
      >
        {{ t('ui.previous') }}</button
      ><button
        type="button"
        class="btn btn-outline btn-sm"
        :disabled="busy || !next"
        @click="emit('turn', 1)"
      >
        {{ t('ui.next') }}
      </button>
    </div>
  </div>
</template>
