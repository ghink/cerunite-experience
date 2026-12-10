<script setup lang="ts">
const { t } = useLocale()
definePageMeta({ layout: 'auth' })
useHead(() => ({ title: t('ui.sign_in') }))
</script>
<template><AuthForm /></template>
