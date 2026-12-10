<script setup lang="ts">
import type { PasskeyInput } from '@cerunite/sdk/api'
/** 接收已接受的通行密钥的延续 */
const props = defineProps<{ complete: AuthenticationContinuation }>()
const { t } = useLocale()
const sdk = useCeruniteAPI('account')
const { binding } = useAuthenticationContext()

// 通行密钥弹窗也占用当前认证步骤，等待用户处理时防止其他登录方式重复提交
const { busy, working, error, run } = useAuthenticationStep()
const supported = passkeysSupported()
const guard = useAttemptGuard(() => binding.value, clearOutcome)
let conditional: { prompting: boolean } | undefined

/** 清除之前的尝试结果 */
function clearOutcome() {
  cancelAutofill()
  error.value = ''
}

/** 在保留正常身份验证功能的同时，取消条件提示 */
function cancelAutofill() {
  const request = conditional
  conditional = undefined
  if (request?.prompting) cancelPasskeyPrompt()
}
watch(
  busy,
  (working) => {
    if (working) cancelAutofill()
  },
  { flush: 'sync' },
)

/** 完成通行密钥质询，并仅在请求有效时继续 */
async function finish(body: PasskeyInput, current: () => boolean) {
  const result = await sdk.call('postAuthPasskeyFinish', { body })
  if (current()) await props.complete(result)
}

/** 提供通行密钥自动填充功能，同时不阻止手动登录 */
async function offerAutofill() {
  if (!supported || busy.value) return
  const request = { prompting: false }
  conditional = request
  try {
    if (!(await passkeyAutofillSupported()) || conditional !== request) return
    const challenge = await sdk.call('postAuthPasskeyBegin')
    if (conditional !== request) return
    request.prompting = true
    const body = await passkeyAssertion(challenge, true)
    if (!body || conditional !== request) return
    conditional = undefined
    await run(() => guard.attempt((current) => finish(body, current)))
  } catch {
    // 背景发现时，明确的登录控制仍然可用
  } finally {
    if (conditional === request) conditional = undefined
  }
}
onMounted(offerAutofill)

/** 使用浏览器提供的通行密钥登录，并继续流程 */
async function authenticate() {
  cancelAutofill()
  await run(() =>
    guard.attempt(async (current) => {
      const challenge = await sdk.call('postAuthPasskeyBegin')
      if (!current()) return
      const body = await passkeyAssertion(challenge)
      if (!body || !current()) return
      await finish(body, current)
    }),
  )
}
</script>
<template>
  <div v-if="supported">
    <div class="my-6 flex items-center gap-4 text-[11px] text-muted">
      <div class="h-px flex-1 bg-base-300" />
      {{ t('ui.or_use_a_passkey') }}
      <div class="h-px flex-1 bg-base-300" />
    </div>
    <button
      type="button"
      class="btn btn-outline h-12 w-full border-base-300 font-normal"
      :disabled="busy"
      @click="authenticate"
    >
      <span v-if="working" class="loading loading-spinner loading-xs" /><AppIcon
        v-else
        name="fingerprint"
        :size="21"
      />{{ t('ui.sign_in_with_a_passkey') }}
    </button>
    <p class="muted mt-3 text-center text-[11px]">
      {{ t('ui.sign_in_securely_with_fingerprint_face_or_device_unlock') }}
    </p>
    <FormFeedback :error="error" class="mt-3" />
  </div>
</template>
