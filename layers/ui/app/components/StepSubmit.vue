<script setup lang="ts">
/** 接收操作名称，该步骤是否正常工作，以及提交是否不可用 */
defineProps<{ label: string; working?: boolean; disabled?: boolean }>()
</script>
<template>
  <button type="submit" class="btn btn-primary h-12 w-full" :disabled="disabled">
    <span v-if="working" class="loading loading-spinner loading-xs" />{{ label
    }}<AppIcon v-if="!working" name="arrow" :size="17" />
  </button>
</template>
