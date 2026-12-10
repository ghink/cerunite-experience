<script setup lang="ts">
import type { ApiResponse } from '@cerunite/sdk/api'
const { t } = useLocale()
const sdk = useCeruniteAPI('admin')
const { busy, error, success, run } = useFeedback()
const published = useLatestQuery<ApiResponse<'getAdminSigningKeys'>['keys']>([])
const { data: keys } = published

/** 读取用于签名和验证已发放令牌的密钥 */
function load() {
  return published.load(async (signal) => (await sdk.call('getAdminSigningKeys', { signal })).keys)
}
onMounted(load)

/** 再次加载部署的关键文件，并显示之后发布的密钥 */
async function reload() {
  await run(async () => {
    const reloaded = await sdk.call('postAdminSigningKeysReload')
    await published.load(() => Promise.resolve(reloaded.keys))
  }, t('ui.sign_in_keys_reloaded'))
}
</script>
<template>
  <section class="panel mb-6 p-6">
    <h2 class="section-title">{{ t('ui.sign_in_keys') }}</h2>
    <p class="muted mt-2 text-sm">
      {{ t('ui.view_the_current_sign_in_keys_and_reload_them_after') }}
    </p>
    <FormFeedback :error="error" :success="success" />
    <ReadState
      class="my-4"
      :loading="published.loading.value"
      :loaded="published.loaded.value"
      :error="published.error.value"
      :empty="!keys.length"
      :loading-text="t('ui.loading')"
      :empty-text="t('ui.no_sign_in_keys_are_published')"
      @retry="load"
    >
      <ul class="mono space-y-2 text-xs">
        <li v-for="key in keys" :key="key.kid">
          {{ key.kid }} · {{ key.algorithm }} ·
          {{ key.active ? t('ui.active_signing_key') : t('ui.verification_only') }}
        </li>
      </ul>
    </ReadState>
    <button type="button" class="btn btn-outline btn-sm" :disabled="busy" @click="reload">
      {{ t('ui.reload_deployed_key_files') }}
    </button>
  </section>
</template>
