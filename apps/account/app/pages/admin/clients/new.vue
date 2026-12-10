<script setup lang="ts">
const { t } = useLocale()
definePageMeta({ middleware: 'admin' })
useHead(() => ({ title: t('ui.create_application') }))
</script>
<template>
  <ApplicationEditor />
</template>
