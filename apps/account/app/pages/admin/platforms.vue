<script setup lang="ts">
definePageMeta({ middleware: 'admin' })
const { t } = useLocale()
useHead(() => ({ title: t('ui.platform_integrations') }))
</script>
<template><ServiceConnectors mode="platforms" /></template>
