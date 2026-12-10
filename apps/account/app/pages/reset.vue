<script setup lang="ts">
const { t } = useLocale()
definePageMeta({ layout: 'auth' })
useHead(() => ({ title: t('ui.recover_password') }))
</script>
<template><AuthForm mode="reset" /></template>
