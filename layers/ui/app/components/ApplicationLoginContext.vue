<script setup lang="ts">
import type { ConsentInteraction } from '@cerunite/sdk/api'
/** 接收应用的登录信息，并持续跟踪该信息，同时记录名为该信息的读取状态 */
defineProps<{
  interaction: ConsentInteraction | null
  loading: boolean
  error: string
  expired: boolean
}>()
/** 请求用户再次阅读应用内容，或在不等待请求结束的情况下登录 */
const emit = defineEmits<{ retry: []; leave: [] }>()
const { t } = useLocale()
</script>
<template>
  <div
    v-if="loading || interaction || error"
    class="mb-5 rounded-2xl border border-base-300 bg-base-200/70 p-4"
    :aria-busy="loading"
  >
    <p v-if="loading" class="muted text-xs" role="status">{{ t('ui.loading_applications') }}</p>
    <div v-else-if="expired" role="alert">
      <p class="text-sm font-semibold">{{ t('ui.the_application_sign_in_request_has_expired') }}</p>
      <p class="muted mt-1.5 text-xs leading-relaxed">
        {{ t('ui.return_to_the_application_and_start_signing_in_again_or') }}
      </p>
      <button type="button" class="btn btn-outline btn-sm mt-3.5" @click="emit('leave')">
        {{ t('ui.sign_in_to_the_account_centre') }}
      </button>
    </div>
    <div v-else-if="error" role="alert">
      <p class="text-xs text-error">
        {{ t('ui.the_application_details_are_temporarily_unavailable_reload_them_or_return') }}
      </p>
      <button type="button" class="btn btn-outline btn-sm mt-3" @click="emit('retry')">
        {{ t('ui.reload') }}
      </button>
    </div>
    <template v-else-if="interaction">
      <p class="muted mb-2.5 flex items-center gap-2 text-xs">
        <span class="h-1.5 w-1.5 shrink-0 rounded-full bg-success" aria-hidden="true" />
        {{ t('ui.continue_after_signing_in') }}
      </p>
      <ApplicationIdentity
        :name="interaction.client.name"
        :name-i18n="interaction.client.name_i18n"
        :branding="interaction.client.branding"
      />
    </template>
  </div>
</template>
