<script setup lang="ts">
import type { PublicConfig } from '@cerunite/sdk/api'
const { t } = useLocale()
const publicConfiguration = usePublicConfig()
const configuration = useLatestQuery<PublicConfig | null>(null)
const { data: config } = configuration
const services = computed(() => [
  {
    label: t('ui.self_service_registration'),
    enabled: config.value?.registration,
    on: t('ui.open'),
    off: t('ui.closed'),
  },
  {
    label: t('ui.email_verification'),
    enabled: config.value?.email_enabled,
    on: t('ui.configured'),
    off: t('ui.not_configured'),
  },
  {
    label: t('ui.sms_verification'),
    enabled: config.value?.sms_enabled,
    on: t('ui.configured'),
    off: t('ui.not_configured'),
  },
])

/** 读取实例的公共配置 */
function reload() {
  return configuration.load(() => publicConfiguration.read(true))
}
onMounted(() => configuration.load(() => publicConfiguration.read()))
/** 再次提供读取配置的方法 */
defineExpose({ reload })
</script>
<template>
  <section class="panel p-6">
    <h2 class="section-title mb-6">{{ t('ui.service_configuration') }}</h2>
    <ReadState
      :loading="configuration.loading.value"
      :loaded="configuration.loaded.value"
      :error="configuration.error.value"
      :empty="!config"
      :loading-text="t('ui.loading_configuration')"
      @retry="reload"
    >
      <dl class="space-y-5 text-sm">
        <div
          v-for="service in services"
          :key="service.label"
          class="flex items-center justify-between"
        >
          <dt class="muted">{{ service.label }}</dt>
          <dd class="pill" :class="!service.enabled && 'pill-off'">
            {{ service.enabled ? service.on : service.off }}
          </dd>
        </div>
      </dl>
    </ReadState>
    <div class="mt-7 rounded-xl bg-base-200 p-4">
      <p class="muted text-xs leading-relaxed">
        {{ t('ui.connect_your_products_and_manage_sign_in_in_one_place') }}
      </p>
    </div>
    <NuxtLink to="/admin/clients" class="btn btn-primary mt-6 w-full text-xs"
      ><AppIcon name="plus" :size="16" />{{ t('ui.connect_an_application') }}</NuxtLink
    >
  </section>
</template>
