<script setup lang="ts">
import type { NuxtError } from '#app'

/** 接收替换应用的失败信息 */
const props = defineProps<{ error: NuxtError }>()
const { locale, t } = useLocale()
const missing = computed(() => props.error.status === 404)
const title = computed(() =>
  missing.value ? t('ui.page_not_found') : t('ui.something_went_wrong_on_this_page'),
)
const actions = ref<HTMLElement | null>(null)
useHead(() => ({ htmlAttrs: { lang: locale.value }, title: title.value }))
onMounted(() => actions.value?.querySelector('button')?.focus())

/** 在丢弃失败后重新加载当前地址 */
function retry() {
  reloadNuxtApp({ force: true })
}

/** 重新加载账号中心，以便在显示任何内容之前先进行会话验证 */
function leave() {
  reloadNuxtApp({ path: '/', force: true })
}
</script>
<template>
  <main class="bootstrap-screen">
    <div class="max-w-sm text-center" role="alert">
      <h1 class="text-base font-medium text-base-content">{{ title }}</h1>
      <p class="muted mb-6 mt-2 text-sm leading-relaxed">
        {{
          missing
            ? t('ui.the_address_may_be_wrong_or_the_page_may_have')
            : t('ui.try_again_if_the_problem_continues_come_back_later')
        }}
      </p>
      <div ref="actions" class="flex flex-wrap justify-center gap-3">
        <button v-if="!missing" type="button" class="btn btn-primary" @click="retry">
          {{ t('ui.try_again') }}
        </button>
        <button type="button" class="btn btn-outline" @click="leave">
          {{ t('ui.go_to_the_account_centre') }}
        </button>
      </div>
    </div>
  </main>
</template>
