<script setup lang="ts">
const { t } = useLocale()
const { user } = useAccount()
const route = useRoute()
definePageMeta({ middleware: 'auth' })
useHead(() => ({ title: t('ui.profile') }))
</script>
<template>
  <div>
    <div v-if="user" :key="user.uid" class="space-y-6">
      <AccountProfileEditor />
      <AccountContacts />
    </div>
    <NuxtLink
      v-else
      class="btn btn-primary"
      :to="loginDestination(undefined, route.fullPath, false, route.query.ui_locales)"
    >
      {{ t('ui.sign_in') }}
    </NuxtLink>
  </div>
</template>
