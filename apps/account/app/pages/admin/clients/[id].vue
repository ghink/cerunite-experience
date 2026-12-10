<script setup lang="ts">
const { t } = useLocale()
definePageMeta({ middleware: 'admin' })
useHead(() => ({ title: t('ui.applications') }))
const route = useRoute()
const clientID = computed(() => String(route.params.id))
</script>
<template>
  <ApplicationEditor :key="clientID" :client-id="clientID" />
</template>
