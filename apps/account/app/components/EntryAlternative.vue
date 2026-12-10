<script setup lang="ts">
/** 如果服务器推荐了一个入口页面，则接收适合所输入联系人的入口页面 */
const props = defineProps<{ page: 'login' | 'register' | '' }>()
const { t } = useLocale()
const { data: publicConfig } = usePublicConfig()
const { preserve } = useAuthenticationContext()
const offered = computed(
  () =>
    props.page === 'login' ||
    (props.page === 'register' && publicConfig.value?.registration !== false),
)
</script>
<template>
  <NuxtLink v-if="offered" :to="{ path: '/' + page, query: preserve }" class="link text-primary">{{
    page === 'login' ? t('ui.back_to_sign_in') : t('ui.register_now')
  }}</NuxtLink>
</template>
