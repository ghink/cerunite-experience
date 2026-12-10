<script setup lang="ts">
definePageMeta({ middleware: 'admin' })
const { t } = useLocale()
useHead(() => ({ title: t('ui.connectors') }))
</script>
<template><ServiceConnectors /></template>
