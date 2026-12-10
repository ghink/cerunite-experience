<script setup lang="ts">
/** 接收一张肖像图及其作为回退初始值所使用的名称 */
const props = defineProps<{ src?: string | undefined; name?: string | undefined }>()
const failed = ref(false)
const graphemeReader = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
const initial = computed(() => {
  const name = props.name?.trim() || 'C'
  return graphemeReader.segment(name).containing(0)?.segment.toUpperCase() ?? 'C'
})
watch(
  () => props.src,
  () => {
    failed.value = false
  },
)
</script>
<template>
  <span
    class="inline-grid shrink-0 place-items-center overflow-hidden rounded-full bg-base-200 font-semibold text-primary"
  >
    <img
      v-if="src && !failed"
      :src="src"
      alt=""
      class="h-full w-full object-cover"
      referrerpolicy="no-referrer"
      decoding="async"
      @error="failed = true"
    />
    <span v-else aria-hidden="true">{{ initial }}</span>
  </span>
</template>
