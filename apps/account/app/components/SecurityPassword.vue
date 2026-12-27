<script setup lang="ts">
const { t } = useLocale()
/** 在下次登录时接收保存的待处理授权请求 */
const props = defineProps<{ request?: string | undefined }>()
const { user } = useAccount()
const sdk = useCeruniteAPI('account')
const ending = useSessionEndingChange()
const { busy, error, run } = useFeedback()
const hasPassword = computed(() => user.value?.has_password !== false)
const currentPassword = ref(''),
  password = ref(''),
  confirmPassword = ref('')
const { minLength, lengthError, vPasswordValidity } = usePasswordPolicy(password)
const detailsEl = ref<HTMLDetailsElement | null>(null)
const currentInput = ref<HTMLInputElement | null>(null)
const passwordInput = ref<HTMLInputElement | null>(null)
const confirmInput = ref<HTMLInputElement | null>(null)
const feedbackID = useId()
const invalid = ref<'current_password' | 'password' | 'confirmation' | undefined>()
const passwordPolicyCodes = new Set([
  'password_blocked_word',
  'password_breached',
  'password_byte_length',
  'password_classes',
  'password_length',
  'password_repeated',
  'password_user_info',
])

watch(
  [currentPassword, password, confirmPassword],
  () => {
    if (!invalid.value) return
    invalid.value = undefined
    error.value = ''
  },
  { flush: 'sync' },
)

/** 标识服务器报告需要修正的密码字段 */
function rejectedField(failure: unknown) {
  if (!(failure instanceof ApiError)) return
  const field = failure.validation?.field
  if (field === 'password' || field === 'current_password') return field
  if (hasPassword.value && failure.knownErrorCode === 'verification_expired')
    return 'current_password'
  if (failure.knownErrorCode && passwordPolicyCodes.has(failure.knownErrorCode)) return 'password'
  return undefined
}

/** 将焦点转移到需要修正的被拒绝提交的内容上，必要时自动展开折叠面板 */
async function focusFailure() {
  if (detailsEl.value && !detailsEl.value.open) {
    detailsEl.value.open = true
  }
  await nextTick()
  if (!error.value) return
  const fields = {
    current_password: currentInput,
    password: passwordInput,
    confirmation: confirmInput,
  }
  if (invalid.value) fields[invalid.value].value?.focus()
}

/** 更改密码，或为没有密码的账号设置第一个密码 */
async function changePassword() {
  if (busy.value) return
  invalid.value = undefined
  if (password.value !== confirmPassword.value) {
    invalid.value = 'confirmation'
    error.value = apiErrorMessage(ErrPasswordMismatch)
    await focusFailure()
    return
  }

  const existing = hasPassword.value
  await run(async () => {
    const current = currentPassword.value
    const replacement = password.value
    try {
      await sdk.call('postAccountPassword', {
        body: existing
          ? { current_password: current, password: replacement }
          : { password: replacement },
      })
    } catch (failure) {
      if (current === currentPassword.value && replacement === password.value)
        invalid.value = rejectedField(failure)
      if (detailsEl.value && !detailsEl.value.open) detailsEl.value.open = true
      throw failure
    }

    // 在离开前清除输入的密码
    currentPassword.value = ''
    password.value = ''
    confirmPassword.value = ''
    await ending.finish(
      existing
        ? t('ui.password_updated_all_devices_have_been_signed_out_sign_in')
        : t('ui.password_set_all_devices_have_been_signed_out_sign_in'),
      props.request,
    )
  })
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- 失败的异步操作可以指定一个字段进行关注
  if (invalid.value) await focusFailure()
}
</script>
<template>
  <section class="panel overflow-hidden" aria-labelledby="security-password-title">
    <details ref="detailsEl" class="group">
      <summary
        class="security-password-summary flex cursor-pointer list-none flex-wrap items-center gap-4 px-6 py-5 transition hover:bg-base-200/40"
      >
        <span class="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-base-200 text-muted"
          ><AppIcon name="lock" :size="20"
        /></span>
        <div class="min-w-0 flex-1">
          <div class="flex flex-wrap items-center gap-2.5">
            <span id="security-password-title" class="section-title">
              {{ t('ui.sign_in_password') }}
            </span>
            <span class="pill" :class="!hasPassword && 'pill-off'">
              {{ hasPassword ? t('ui.password_is_set') : t('ui.password_not_set') }}
            </span>
          </div>
          <p class="muted mt-1 text-xs">
            {{
              hasPassword
                ? t('ui.use_a_unique_sufficiently_long_password_to_protect_your_account')
                : t('ui.this_account_has_no_password_yet_once_set_you_can')
            }}
          </p>
        </div>
        <span class="btn btn-outline pointer-events-none min-h-10 sm:btn-sm sm:min-h-0">
          {{ hasPassword ? t('ui.update_password') : t('ui.set_password') }}
        </span>
      </summary>
      <form
        class="field-grid grid gap-5 border-t border-base-300 bg-base-200/35 p-6"
        :class="hasPassword ? 'sm:grid-cols-3' : 'sm:grid-cols-2'"
        @submit.prevent="changePassword"
      >
        <label v-if="hasPassword" class="field"
          >{{ t('ui.current_password')
          }}<input
            ref="currentInput"
            v-model="currentPassword"
            name="current_password"
            type="password"
            class="input"
            autocomplete="current-password"
            :aria-invalid="invalid === 'current_password' || undefined"
            :aria-describedby="invalid === 'current_password' ? feedbackID : undefined"
            required /></label
        ><label class="field"
          >{{ t('ui.new_password') }}
          <div class="space-y-2">
            <input
              ref="passwordInput"
              v-model="password"
              v-password-validity="lengthError"
              name="new_password"
              type="password"
              class="input"
              autocomplete="new-password"
              :aria-invalid="invalid === 'password' || undefined"
              :aria-describedby="invalid === 'password' ? feedbackID : undefined"
              :placeholder="t('ui.at_least_0_characters', { 0: minLength })"
              required
            /><PasswordStrengthMeter :password="password" :min-length="minLength" />
          </div>
          <small v-if="lengthError">{{ lengthError }}</small></label
        ><label class="field"
          >{{ t('ui.confirm_new_password')
          }}<input
            ref="confirmInput"
            v-model="confirmPassword"
            name="confirm_password"
            type="password"
            class="input"
            autocomplete="new-password"
            :aria-invalid="invalid === 'confirmation' || undefined"
            :aria-describedby="invalid === 'confirmation' ? feedbackID : undefined"
            required
        /></label>
        <div class="space-y-3 sm:col-span-full">
          <FormFeedback :id="feedbackID" :error="error" />
          <p id="security-password-consequence" class="text-xs leading-relaxed text-warning">
            {{
              hasPassword
                ? t('ui.updating_your_password_signs_out_every_device_including_this_one')
                : t('ui.setting_a_password_signs_out_every_device_including_this_one')
            }}
          </p>
          <button
            type="submit"
            class="btn btn-primary min-h-10 sm:btn-sm sm:min-h-0"
            :disabled="busy"
            aria-describedby="security-password-consequence"
          >
            {{ hasPassword ? t('ui.update_password') : t('ui.set_password') }}
          </button>
        </div>
      </form>
    </details>
  </section>
</template>
<style scoped>
.security-password-summary::-webkit-details-marker {
  display: none;
}
</style>
