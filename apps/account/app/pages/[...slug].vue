<script setup lang="ts">
const { t } = useLocale()
definePageMeta({ layout: 'auth', unmatched: true })
useHead(() => ({ title: t('ui.page_not_found') }))
</script>
<template>
  <div class="text-center">
    <h1 class="text-2xl font-semibold">{{ t('ui.page_not_found') }}</h1>
    <p class="muted mb-8 mt-3 text-sm leading-relaxed">
      {{ t('ui.the_address_may_be_wrong_or_the_page_may_have') }}
    </p>
    <NuxtLink to="/" class="btn btn-primary w-full">{{
      t('ui.go_to_the_account_centre')
    }}</NuxtLink>
  </div>
</template>
