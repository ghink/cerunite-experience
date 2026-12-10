<script setup lang="ts">
/** 接收一次读取的状态以及正在进行的读取的文本和没有记录的结果 */
const props = defineProps<{
  loading: boolean
  loaded: boolean
  error: string
  empty: boolean
  loadingText: string
  emptyText?: string
  retryText?: string | undefined
}>()
/** 请求重复一次失败的读取操作 */
const emit = defineEmits<{ retry: [] }>()
const { t } = useLocale()
const retry = ref<HTMLButtonElement | null>(null)
const region = ref<HTMLElement | null>(null)
let requestedRetry = false

/** 重复读取并记住用户在此区域内的焦点 */
function repeat() {
  requestedRetry = true
  emit('retry')
}

/** 在读取失败时恢复用户的控制权 */
async function restoreFocus() {
  if (props.loading) return
  const displaced = requestedRetry || region.value?.contains(document.activeElement)
  requestedRetry = false
  if (!props.error || !displaced) return
  await nextTick()
  if (document.activeElement === document.body) retry.value?.focus()
}

watch([() => props.loading, () => props.error], restoreFocus)
</script>
<template>
  <div ref="region" :aria-busy="loading">
    <div v-if="error" class="p-6">
      <FormFeedback inline :error="error" />
      <button
        ref="retry"
        type="button"
        class="btn btn-outline btn-sm mt-4"
        :disabled="loading"
        @click="repeat"
      >
        {{ retryText || t('ui.reload') }}
      </button>
    </div>
    <template v-if="loaded">
      <slot v-if="!empty" />
      <slot v-else-if="!error" name="empty">
        <p class="empty-state">{{ emptyText }}</p>
      </slot>
    </template>
    <p v-else-if="loading" class="empty-state" role="status">{{ loadingText }}</p>
  </div>
</template>
