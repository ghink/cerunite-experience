<script setup lang="ts">
/** 保存与目录表单共享的搜索文本 */
const query = defineModel<string>({ required: true })
</script>

<template>
  <input v-model="query" type="search" v-bind="codePointLimit(200)" />
</template>
