<script setup lang="ts">
const { t } = useLocale()
definePageMeta({ layout: 'auth' })
useHead(() => ({ title: t('ui.confirm_email_link') }))
const route = useRoute()
const visit = ref(0)

// 为每个传入的链接分配独立的表单，同时保留已清除的地址的当前形式
watch(
  () => route.hash,
  (hash) => {
    if (hash) visit.value++
  },
  { flush: 'sync' },
)
</script>
<template><EmailLinkConfirmation :key="visit" /></template>
