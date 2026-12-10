<script setup lang="ts">
defineOptions({ inheritAttrs: false })
/** 接收结果形式以及失败应如何通知 */
const props = defineProps<{
  /** 在动作附近显示持久性错误 */
  error?: string
  /** 宣布接受的结果 */
  success?: string
  /** 在动作旁边显示接受的结果 */
  inline?: boolean
}>()
const toasts = useToasts()
watch(
  () => props.success,
  (message) => {
    if (message && !props.inline) toasts.show('success', message)
  },
  { immediate: true, flush: 'sync' },
)
</script>
<template>
  <div v-if="error || (inline && success)" v-bind="$attrs" class="space-y-3">
    <div
      v-if="error"
      role="alert"
      class="rounded-xl border border-error/30 bg-error-soft px-4 py-3 text-sm leading-relaxed text-error"
    >
      {{ error }}
    </div>
    <div
      v-if="inline && success"
      role="status"
      class="rounded-xl border border-success/30 bg-success-soft px-4 py-3 text-sm leading-relaxed text-success"
    >
      {{ success }}
    </div>
  </div>
</template>
