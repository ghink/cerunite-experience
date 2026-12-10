<script setup lang="ts">
// cspell:ignore color Dialog
const { locale, t } = useLocale()
const { status, load } = usePublicConfig()
const route = useRoute()
const { failure } = useNavigationFailure()
const retrying = ref(false)
const retryControl = ref<HTMLButtonElement | null>(null)
const blocked = computed(
  () => failure.value?.blocking === true && failure.value.target === route.fullPath,
)
const unavailable = computed(() => status.value === 'error' || blocked.value)
useHead(() => ({
  htmlAttrs: { lang: locale.value },
}))

/** 将键盘焦点移动到重试控件上 */
function focusRetry() {
  retryControl.value?.focus()
}

/** 对当前地址重复失败的配置读取和会话检查 */
async function retry() {
  if (retrying.value) return
  retrying.value = true
  try {
    // 重新加载启动状态后再重试被阻止的路由，保留用户原先要访问的路径和查询条件
    if (status.value !== 'ready') await load()
    if (status.value === 'ready' && blocked.value)
      await navigateTo(
        { path: route.path, query: route.query, hash: route.hash, force: true },
        { replace: true },
      )
  } finally {
    retrying.value = false
    await nextTick()
    focusRetry()
  }
}
</script>
<template>
  <NuxtLoadingIndicator color="var(--color-primary)" />
  <ToastHost />
  <ReauthenticationDialogue />
  <ConfirmationDialogue />
  <Transition name="bootstrap" mode="out-in" appear>
    <div v-if="status === 'loading'" key="bootstrap" class="bootstrap-screen">
      <div role="status" :aria-label="t('ui.loading_2')">
        <span class="bootstrap-spinner" aria-hidden="true" />
        <span class="sr-only">{{ t('ui.loading_2') }}</span>
      </div>
    </div>
    <div v-else-if="unavailable" key="unavailable" class="bootstrap-screen">
      <div class="max-w-sm text-center" role="alert">
        <p class="text-base font-medium text-base-content">{{ t('ui.unable_to_load_the_page') }}</p>
        <p class="muted mb-6 mt-2 text-sm leading-relaxed">
          {{ blocked ? failure?.message : t('ui.check_your_network_connection_and_try_again') }}
        </p>
        <button
          ref="retryControl"
          type="button"
          class="btn btn-outline"
          :disabled="retrying"
          @click="retry"
          @vue:mounted="focusRetry"
        >
          <span v-if="retrying" class="loading loading-spinner loading-xs" />{{ t('ui.try_again') }}
        </button>
      </div>
    </div>
    <div v-else key="application">
      <NuxtLayout><NuxtPage /></NuxtLayout>
    </div>
  </Transition>
</template>
