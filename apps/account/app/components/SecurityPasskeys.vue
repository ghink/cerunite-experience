<script setup lang="ts">
import type { Passkey } from '@cerunite/sdk/api'
const { t } = useLocale()
const sdk = useCeruniteAPI('account')
const { busy, error, success, run } = useFeedback()
const enrolled = useLatestQuery<Passkey[]>([])
const { data: passkeys } = enrolled
const customName = ref<string>()
const passkeyName = computed({
  /** 在输入名称之前显示当前语言的默认设置 */
  get: () => customName.value ?? t('ui.my_passkey'),
  /** 在语言切换时保留用户选择的名称 */
  set: (name: string) => (customName.value = name),
})
const removing = ref('')
const supported = passkeysSupported()
const confirmControl = ref<HTMLButtonElement[]>([])

/** 读取该账号已注册的通行密钥 */
function load() {
  return enrolled.load(
    async (signal) => (await sdk.call('getAccountPasskeys', { signal })).passkeys,
  )
}
onMounted(load)

/** 在设备上设置通行密钥，并重新加载列表，除非浏览器提示被关闭 */
async function addPasskey() {
  await run(async () => {
    const challenge = await sdk.call('postAccountPasskeysBegin')
    const body = await passkeyRegistration(challenge, passkeyName.value)
    if (!body) return
    await sdk.call('postAccountPasskeysFinish', { body })
    await load()
    success.value = t('ui.passkey_added')
  })
}

/** 请求在通行密钥对应的行中进行确认以移除 */
async function askRemoval(id: string) {
  removing.value = id
  await nextTick()
  confirmControl.value[0]?.focus()
}

/** 移除已确认的通行密钥并重新加载列表 */
async function removePasskey(id: string) {
  await run(async () => {
    await sdk.call('deleteAccountPasskeysById', { params: { id } })
    removing.value = ''
    await load()
  }, t('ui.passkey_removed'))
}
</script>
<template>
  <section class="panel overflow-hidden" aria-labelledby="security-passkeys-title">
    <div class="flex flex-wrap items-start gap-4 border-b border-base-300 px-6 py-5">
      <span class="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"
        ><AppIcon name="fingerprint" :size="22"
      /></span>
      <div class="min-w-0 flex-1">
        <div class="flex flex-wrap items-center gap-2.5">
          <h3 id="security-passkeys-title" class="section-title">{{ t('ui.passkeys') }}</h3>
          <span class="pill">{{ t('ui.recommended') }}</span>
        </div>
        <p class="muted mt-1 text-xs leading-relaxed">
          {{ t('ui.sign_in_with_your_device_s_fingerprint_face_or_unlock') }}
        </p>
      </div>
    </div>
    <div class="p-6">
      <FormFeedback :error="error" :success="success" class="mb-4" />
      <ReadState
        class="divide-y divide-base-300"
        :loading="enrolled.loading.value"
        :loaded="enrolled.loaded.value"
        :error="enrolled.error.value"
        :empty="!passkeys.length"
        :loading-text="t('ui.loading_passkeys')"
        :empty-text="t('ui.no_passkeys_added_yet')"
        @retry="load"
      >
        <div
          v-for="key in passkeys"
          :key="key.id"
          class="flex flex-wrap items-center gap-3 py-3.5 first:pt-0"
        >
          <span class="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-base-200 text-muted">
            <AppIcon name="key" :size="17" />
          </span>
          <div class="min-w-0 flex-1">
            <p class="text-sm font-medium">{{ key.name || t('ui.passkey') }}</p>
            <p class="muted mt-0.5 text-xs tabular-nums">
              {{ t('ui.added_on_0', { 0: displayDate(key.created_at) }) }}
            </p>
          </div>
          <div
            v-if="removing === key.id"
            class="ml-auto flex flex-wrap items-center gap-2"
            role="group"
            :aria-label="t('ui.confirm_passkey_removal')"
          >
            <p class="text-xs text-error">
              {{ t('ui.removing_this_passkey_prevents_this_device_from_using_it_to') }}
            </p>
            <button
              type="button"
              ref="confirmControl"
              class="btn btn-error min-h-10 sm:btn-sm sm:min-h-0"
              :disabled="busy"
              @click="removePasskey(key.id)"
            >
              {{ t('ui.confirm_removal') }}</button
            ><button
              type="button"
              class="btn btn-ghost min-h-10 sm:btn-sm sm:min-h-0"
              :disabled="busy"
              @click="removing = ''"
            >
              {{ t('ui.cancel') }}
            </button>
          </div>
          <button
            type="button"
            v-else
            class="btn btn-ghost ml-auto min-h-10 text-error sm:btn-sm sm:min-h-0"
            :disabled="busy"
            @click="askRemoval(key.id)"
          >
            {{ t('ui.remove') }}
          </button>
        </div>
      </ReadState>
      <form
        class="mt-5 flex flex-wrap items-end gap-3 border-t border-base-300 pt-5"
        @submit.prevent="addPasskey"
      >
        <label class="field min-w-0 flex-1 sm:max-w-xs"
          >{{ t('ui.passkey_name')
          }}<input
            v-model="passkeyName"
            class="input"
            required
            v-bind="codePointLimit(80)"
            :placeholder="t('ui.e_g_my_macbook')" /></label
        ><button
          type="submit"
          class="btn btn-primary h-12"
          :disabled="busy || !passkeyName || !supported"
        >
          <AppIcon name="plus" :size="16" />{{ t('ui.add_passkey') }}
        </button>
      </form>
      <p v-if="!supported" class="muted mt-3 text-xs">
        {{ t('ui.this_browser_does_not_support_passkeys_add_one_from_a') }}
      </p>
    </div>
  </section>
</template>
