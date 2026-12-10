<script setup lang="ts">
/** 接收页面顶部显示的标题和可选上下文 */
defineProps<{ eyebrow?: string; title: string; description?: string }>()
</script>
<template>
  <header class="mb-8 flex flex-wrap items-end justify-between gap-5">
    <div>
      <p v-if="eyebrow" class="eyebrow mb-3">{{ eyebrow }}</p>
      <h1 class="page-title">{{ title }}</h1>
      <p v-if="description" class="page-subtitle">{{ description }}</p>
    </div>
    <slot />
  </header>
</template>
