<script setup lang="ts">
const { t } = useLocale()
definePageMeta({ layout: 'auth' })
useHead(() => ({ title: t('ui.register_2') }))
</script>
<template><AuthForm mode="register" /></template>
