<script setup lang="ts">
import type { Application } from '@cerunite/sdk/api'
const { t } = useLocale()
const { text: contentText } = useContentText()
/** 接收已保存的应用，其连接详情被显示 */
defineProps<{ application: Application }>()
const base = useRuntimeConfig().public.apiBase.replace(/\/+$/, '')
const discoveryAddress = `${base}/.well-known/openid-configuration`
const discoveryFields = [
  ['issuer', 'Issuer'],
  ['authorization_endpoint', 'Authorisation endpoint'],
  ['token_endpoint', 'Token endpoint'],
  ['jwks_uri', 'JSON Web Key Set'],
] as const
const discovery = useLatestQuery<Record<string, string> | null>(null)
const { error, success, run } = useFeedback()
const links = computed(() => {
  const document = discovery.data.value
  if (!document) return []
  return [
    { label: 'Discovery', address: discoveryAddress },
    ...discoveryFields.flatMap(([field, label]) => {
      const address = document[field]
      return address ? [{ label, address }] : []
    }),
  ]
})

/** 从公共发现文档中读取签发方及其端点 */
async function readDiscovery() {
  await discovery.load(async (signal) => {
    const response = await fetch(discoveryAddress, {
      credentials: 'omit',
      redirect: 'error',
      signal,
    })
    if (!response.ok) throw ErrDiscoveryUnavailable
    const document: unknown = await response.json()
    if (!document || typeof document !== 'object') throw ErrDiscoveryUnavailable
    const values = document as Record<string, unknown>
    const endpoints: Record<string, string> = {}

    // 接入指南只展示已逐项校验的发现端点，任一必需地址无效则整份结果都不可用
    for (const [field] of discoveryFields) {
      const address = values[field]
      if (typeof address !== 'string' || !validDiscoveryAddress(address)) {
        throw ErrDiscoveryUnavailable
      }
      endpoints[field] = address
    }
    return endpoints
  })
}
onMounted(readDiscovery)

/** 验证所宣传的签发方地址是否为纯 HTTP 或 HTTPS URL */
function validDiscoveryAddress(value: string) {
  try {
    const address = new URL(value)
    return ['https:', 'http:'].includes(address.protocol) && !address.username && !address.password
  } catch {
    return false
  }
}

/** 复制一个发现或注册字段的值 */
async function copy(value: string) {
  await run(() => navigator.clipboard.writeText(value), t('ui.copied'))
}
</script>
<template>
  <section class="panel my-6 space-y-3 p-6">
    <h2 class="section-title">
      {{ t('ui.connecting_0', { 0: contentText(application.name, application.name_i18n) }) }}
    </h2>
    <p class="text-sm">
      {{
        application.kind === 'public'
          ? t('ui.share_these_details_with_the_application_owner_to_set_up')
          : t('ui.share_these_details_and_the_application_secret_with_the_application')
      }}
    </p>
    <FormFeedback :error="error || discovery.error.value" :success="success" />
    <p v-if="discovery.loading.value" class="muted text-xs">{{ t('ui.loading_2') }}</p>
    <button v-if="discovery.error.value" type="button" class="btn btn-sm" @click="readDiscovery">
      {{ t('ui.try_again') }}
    </button>
    <dl class="space-y-2 break-all text-xs">
      <div v-for="{ label, address } in links" :key="label">
        <dt class="muted">{{ label }}</dt>
        <dd class="flex items-center gap-2">
          <span class="mono">{{ address }}</span>
          <button
            type="button"
            class="btn btn-ghost btn-xs"
            :aria-label="t('ui.copy_0', { 0: label })"
            @click="copy(address)"
          >
            {{ t('ui.copy') }}
          </button>
        </dd>
      </div>
      <div>
        <dt class="muted">Client ID</dt>
        <dd class="flex items-center gap-2">
          <span class="mono">{{ application.client_id }}</span>
          <button
            type="button"
            class="btn btn-ghost btn-xs"
            :aria-label="t('ui.copy_0', { 0: 'Client ID' })"
            @click="copy(application.client_id)"
          >
            {{ t('ui.copy') }}
          </button>
        </dd>
      </div>
      <div>
        <dt class="muted">{{ t('ui.registered_redirect_uris') }}</dt>
        <dd
          v-for="address in application.redirect_uris"
          :key="address"
          class="flex items-center gap-2"
        >
          <span class="mono">{{ address }}</span>
          <button
            type="button"
            class="btn btn-ghost btn-xs"
            :aria-label="t('ui.copy_0', { 0: address })"
            @click="copy(address)"
          >
            {{ t('ui.copy') }}
          </button>
        </dd>
      </div>
    </dl>
    <p v-if="application.kind === 'confidential'" class="muted text-xs">
      {{ t('ui.keep_the_application_secret_safe_and_share_it_only_with') }}
    </p>
  </section>
</template>
