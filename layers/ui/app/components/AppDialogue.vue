<script setup lang="ts">
// cspell:ignore behavior
/** 配置模态对话框的可访问名称和关闭方式 */
const props = defineProps<{
  /** 标识命名此对话的标题 */
  labelledBy: string
  /** 在受保护的动作执行过程中保持对话的开放状态 */
  blocked?: boolean
  /** 让所有者决定是否可以通过解雇来结束对话 */
  dismiss?: () => unknown
}>()
/** 该实例已关闭 */
const emit = defineEmits<{ close: [] }>()
const { t } = useLocale()
const element = ref<HTMLDialogElement>()
const open = ref(false)

/** 显示模态对话框并为其内容提供原生焦点隔离 */
function showModal() {
  if (!element.value || element.value.open) return
  element.value.showModal()
  open.value = true
}

/** 在所有者完成对话后关闭对话 */
function close() {
  element.value?.close()
  open.value = false
}

/** 对 Escape 和背景应用相同的驳回策略 */
function requestDismissal() {
  if (props.blocked) return
  if (props.dismiss) {
    void props.dismiss()
    return
  }
  close()
}

/** 仅当新请求未重新开启对话时，才会报告关闭事件 */
function closed() {
  if (element.value?.open) return
  open.value = false
  emit('close')
}

/** 暴露开放状态和对话所有者使用的命令 */
defineExpose({ open, showModal, close })
</script>
<template>
  <dialog
    ref="element"
    class="modal"
    :aria-labelledby="labelledBy"
    @cancel.prevent="requestDismissal"
    @close="closed"
  >
    <slot />
    <form class="modal-backdrop" @submit.prevent="requestDismissal">
      <button type="submit" tabindex="-1" :disabled="blocked" :aria-label="t('ui.close')" />
    </form>
  </dialog>
</template>
<style scoped>
.modal {
  overscroll-behavior: contain;
}
.modal :deep(.modal-box) {
  max-height: calc(100dvh - 2rem);
  overflow-y: auto;
  overscroll-behavior: contain;
}
</style>
