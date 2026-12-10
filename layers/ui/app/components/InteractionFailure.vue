<script setup lang="ts">
const { t } = useLocale()
/** 描述了失败的互动过程，以及是否可以通过重复操作来成功完成 */
const props = defineProps<{
  error: string
  busy?: boolean
  retryable?: boolean
  restartText?: string
}>()
/** 在失败的交互中再次尝试 */
const emit = defineEmits<{ retry: []; restart: [] }>()
const retry = ref<HTMLButtonElement | null>(null)
const restart = ref<HTMLButtonElement | null>(null)
const exit = ref<{ $el?: HTMLElement } | null>(null)

/** 将键盘焦点移动到第一个会导致失败的控制项 */
async function focusRecovery() {
  await nextTick()
  if (props.retryable) retry.value?.focus()
  else if (restart.value) restart.value.focus()
  else exit.value?.$el?.focus()
}

onMounted(focusRecovery)
watch([() => props.error, () => props.retryable, () => props.restartText], focusRecovery)
</script>
<template>
  <section class="space-y-3" :aria-label="t('ui.this_request_cannot_continue')">
    <FormFeedback inline :error="error" />
    <button
      v-if="retryable"
      ref="retry"
      type="button"
      class="btn btn-primary w-full"
      :disabled="busy"
      @click="emit('retry')"
    >
      <span v-if="busy" class="loading loading-spinner loading-xs" />{{ t('ui.try_again') }}
    </button>
    <button
      v-if="restartText"
      ref="restart"
      type="button"
      class="btn w-full"
      :class="retryable ? 'btn-outline' : 'btn-primary'"
      :disabled="busy"
      @click="emit('restart')"
    >
      {{ restartText }}
    </button>
    <NuxtLink ref="exit" to="/" class="btn btn-ghost w-full">{{
      t('ui.go_to_the_account_centre')
    }}</NuxtLink>
  </section>
</template>
