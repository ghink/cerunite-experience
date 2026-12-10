<script setup lang="ts">
/** 接收停留在屏幕上的投递确认信息 */
defineProps<{ message: string }>()
</script>
<template>
  <div role="status" aria-live="polite" aria-atomic="true">
    <p
      v-if="message"
      class="mt-3 rounded-xl border border-success/30 bg-success-soft px-4 py-3 text-sm leading-relaxed text-success"
    >
      {{ message }}
    </p>
  </div>
</template>
