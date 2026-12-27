<script setup lang="ts">
import QRCode from 'qrcode'
import { ApiError, type ApiResponses } from '@cerunite/sdk/api'
const { t } = useLocale()
const { name: brand } = useBranding()
/** 接收恢复代码状态，表明注册已成功 */
const props = defineProps<{ recovery: RecoveryCodes }>()
const { user, refresh } = useAccount()
const sdk = useCeruniteAPI('account')
const { busy, error, success, run } = useFeedback()
const entry = useOneTimeCode()
const { code, notice } = entry
const enrolment = ref<ApiResponses['postAccountTotpBegin'] | null>(null)
const qr = ref('')
const needsNewCode = ref(false)
const secretCopyStatus = ref('')
const secretCopyFailed = ref(false)
let secretCopyTimer: ReturnType<typeof setTimeout> | undefined
let activeEnrolment = true
let owner = ''
const beginControl = ref<HTMLButtonElement | null>(null)
const unavailable = computed(() => props.recovery.unavailable.value)

onScopeDispose(() => {
  activeEnrolment = false
  if (secretCopyTimer) clearTimeout(secretCopyTimer)
})

/** 复制 TOTP 手动配置密钥 */
async function copySecret() {
  if (!enrolment.value?.secret) return
  if (secretCopyTimer) clearTimeout(secretCopyTimer)
  try {
    await navigator.clipboard.writeText(enrolment.value.secret)
    if (!activeEnrolment) return
    secretCopyFailed.value = false
    secretCopyStatus.value = t('ui.copied')
  } catch {
    if (!activeEnrolment) return
    secretCopyFailed.value = true
    secretCopyStatus.value = t('ui.copying_failed_show_the_value_and_copy_it_by_hand')
  }
  secretCopyTimer = setTimeout(() => {
    secretCopyStatus.value = ''
    secretCopyFailed.value = false
  }, 3000)
}

/** 读取拥有待处理注册的浏览器会话的标识符 */
async function currentSession() {
  return (await sdk.call('getAuthSession')).session?.id || ''
}

/** 请求一个注册密钥并生成其二维码 */
async function issue() {
  const issued = await sdk.call('postAccountTotpBegin')
  const image = await QRCode.toDataURL(issued.uri, {
    width: 220,
    margin: 2,
    color: { dark: '#173d41', light: '#ffffff' },
  })
  owner = await currentSession()
  qr.value = image
  enrolment.value = issued
  needsNewCode.value = false
  if (secretCopyTimer) clearTimeout(secretCopyTimer)
  secretCopyStatus.value = ''
  secretCopyFailed.value = false
}

/** 取消待处理的注册及其输入的代码 */
function cancel() {
  if (secretCopyTimer) clearTimeout(secretCopyTimer)
  enrolment.value = null
  qr.value = ''
  owner = ''
  needsNewCode.value = false
  secretCopyStatus.value = ''
  secretCopyFailed.value = false
  entry.clear()
}

/** 开始注册并将焦点转移到其代码字段 */
async function begin() {
  if (busy.value || unavailable.value) return
  if (enrolment.value) {
    cancel()
    needsNewCode.value = true
  }
  await run(issue)
  if (enrolment.value) await entry.focus()
}

/** 在验证后请求新的代码，以替换不再属于该会话的注册信息 */
async function returnToForm() {
  code.value = ''
  await run(async () => {
    if ((await currentSession()) === owner) {
      notice.value = t('ui.identity_confirmed_a_code_can_be_used_only_once_enter')
      return
    }
    await issue()
    notice.value = t('ui.identity_confirmed_scan_the_new_qr_code_with_your_authenticator')
  })

  // 当注册无法继续时，返回到起始控制
  if (!error.value) return entry.focus()
  cancel()
  await nextTick()
  beginControl.value?.focus()
}

/** 提交代码并丢弃一个服务器无法再确认的设置 */
async function confirmCode() {
  try {
    return await sdk.call('postAccountTotpConfirm', { body: { code: code.value } })
  } catch (failure) {
    if (failure instanceof ApiError && failure.errorCode === 'totp_enrolment_expired') {
      cancel()
      needsNewCode.value = true
    }
    throw failure
  }
}

/** 使用只提交一次的验证码确认绑定 */
async function confirm() {
  if (unavailable.value) return
  notice.value = ''
  await run(
    async () => {
      const accepted = await props.recovery.issue('enrolment', confirmCode)
      if (!accepted) return
      cancel()
      await refresh()
    },
    t('ui.two_step_verification_enabled_your_other_devices_have_been_signed'),
    { returnToForm },
  )

  // 如需重新配对，等页面切回起始步骤后，把焦点交给重新开始的控件
  if (needsNewCode.value) {
    await nextTick()
    beginControl.value?.focus()
  } else if (error.value) await entry.focus()
}
</script>
<template>
  <div>
    <div v-if="enrolment" class="mt-5 rounded-xl border border-base-300 bg-base-200/70 p-5">
      <h4 class="text-sm font-semibold">
        {{ t('ui.1_scan_the_qr_code_with_your_authenticator') }}
      </h4>
      <div class="my-4 flex flex-wrap items-center gap-5">
        <img
          :src="qr"
          width="172"
          height="172"
          class="rounded-xl border border-base-300 bg-white p-1.5"
          :alt="t('ui.qr_code_to_add_0_two_factor_authentication', { 0: brand })"
        />
        <div class="min-w-0 max-w-sm flex-1">
          <p class="muted text-xs leading-relaxed">
            {{ t('ui.cannot_scan_enter_this_key_in_your_authenticator_manually_never') }}
          </p>
          <div class="mt-3 flex items-center gap-2">
            <code
              class="mono block min-w-0 flex-1 break-all rounded-lg border border-base-300 bg-base-100 p-2.5 text-xs"
              translate="no"
              >{{ enrolment.secret }}</code
            >
            <button
              type="button"
              class="btn btn-outline min-h-10 shrink-0 sm:btn-sm sm:min-h-0"
              @click="copySecret"
            >
              <AppIcon name="copy" :size="15" />
              {{ t('ui.copy') }}
            </button>
          </div>
          <p
            role="status"
            class="mt-1.5 min-h-4 text-xs"
            :class="secretCopyFailed ? 'text-error' : 'text-primary'"
          >
            {{ secretCopyStatus }}
          </p>
        </div>
      </div>
      <button
        type="button"
        class="btn btn-link mb-3 min-h-10 px-0 sm:btn-xs sm:min-h-0"
        :disabled="busy || unavailable"
        @click="begin"
      >
        {{ t('ui.generate_new_totp_qr') }}
      </button>
      <h4 class="mb-3 text-sm font-semibold">
        {{ t('ui.2_enter_the_code_from_your_authenticator') }}
      </h4>
      <form class="flex flex-wrap gap-3" @submit.prevent="confirm">
        <input
          :ref="entry.input"
          v-model.trim="code"
          name="totp_code"
          class="input mono max-w-56"
          autocomplete="one-time-code"
          inputmode="numeric"
          spellcheck="false"
          translate="no"
          :placeholder="t('ui.6_digit_authenticator_code')"
          pattern="[0-9]{6}"
          :aria-label="t('ui.two_step_verification_code')"
          aria-describedby="totp-enrolment-consequence"
          required
        /><button type="submit" class="btn btn-primary h-12" :disabled="busy || unavailable">
          {{ t('ui.enable_3') }}</button
        ><button type="button" class="btn btn-ghost h-12" :disabled="busy" @click="cancel">
          {{ t('ui.cancel') }}
        </button>
      </form>
      <p id="totp-enrolment-consequence" class="mt-4 text-xs leading-relaxed text-warning">
        {{ t('ui.enabling_this_signs_out_your_other_devices_and_revokes_your') }}
      </p>
      <DeliveryNotice :message="notice" />
    </div>
    <FormFeedback :error="error" :success="success" class="mt-4" />
    <button
      type="button"
      v-if="!user?.totp_enabled && !enrolment"
      ref="beginControl"
      class="btn btn-outline mt-5 min-h-10 text-primary sm:btn-sm sm:min-h-0"
      :disabled="busy || unavailable"
      @click="begin"
    >
      {{ needsNewCode ? t('ui.generate_new_totp_qr') : t('ui.set_up_two_step_verification') }}
    </button>
  </div>
</template>
