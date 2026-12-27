<script setup lang="ts">
/** 接收待处理的密码更改以及已接受的密码更改的继续操作 */
const props = defineProps<{
  challengeId: string
  complete: AuthenticationContinuation
}>()
/** 请求放弃质询并重新开始身份验证 */
const emit = defineEmits<{ restart: [] }>()
const { t } = useLocale()
const sdk = useCeruniteAPI('account')
const { busy, working, error, run } = useAuthenticationStep()
const showPassword = ref(false)
const passwordId = useId()
const password = ref('')
const { minLength, lengthError, vPasswordValidity } = usePasswordPolicy(password)
const confirmation = ref('')

// 将本次操作绑定到当前表单或路由，输入目标改变后旧请求自动失效
const guard = useAttemptGuard(() => props.challengeId, clearSecrets)

/** 清除密码替换字段 */
function clearSecrets() {
  password.value = ''
  confirmation.value = ''
  showPassword.value = false
}

/** 在密码步骤处于空闲状态时重新启动登录过程 */
function restart() {
  if (busy.value) return
  guard.invalidate()
  emit('restart')
}

/** 用当前质询的密码替换密码，并以结果继续流程 */
async function submit() {
  await run(() =>
    guard.attempt(async (current) => {
      if (password.value !== confirmation.value) throw ErrPasswordMismatch
      const body = { challenge_id: props.challengeId, password: password.value }
      const result = await sdk.call('postAuthPasswordComplete', { body })
      if (!current()) return
      clearSecrets()
      await props.complete(result)
    }),
  )
}
</script>
<template>
  <form class="space-y-5" @submit.prevent="submit">
    <p class="rounded-xl border border-warning/35 bg-warning-soft p-4 text-sm text-warning">
      {{ t('ui.your_password_needs_updating_set_a_new_password_to_continue') }}
    </p>
    <div class="field">
      <label :for="passwordId">{{ t('ui.new_password') }}</label>
      <div class="relative">
        <input
          :id="passwordId"
          v-model="password"
          v-password-validity="lengthError"
          name="new_password"
          class="input pr-12"
          :type="showPassword ? 'text' : 'password'"
          autocomplete="new-password"
          required
        />
        <button
          type="button"
          class="btn btn-ghost btn-square absolute right-1 top-1/2 min-h-10 min-w-10 -translate-y-1/2 sm:btn-xs sm:right-2 sm:min-h-0 sm:min-w-0"
          :aria-label="showPassword ? t('ui.hide_2') : t('ui.show')"
          :aria-pressed="showPassword"
          @click="showPassword = !showPassword"
        >
          <AppIcon :name="showPassword ? 'eye-off' : 'eye'" :size="16" />
        </button>
      </div>
      <PasswordStrengthMeter :password="password" :min-length="minLength" />
      <small v-if="lengthError">{{ lengthError }}</small>
    </div>
    <label class="field"
      >{{ t('ui.confirm_new_password')
      }}<input
        v-model="confirmation"
        name="confirm_password"
        class="input"
        :type="showPassword ? 'text' : 'password'"
        autocomplete="new-password"
        required /></label
    ><FormFeedback :error="error" /><StepSubmit
      :label="t('ui.set_password_and_continue')"
      :working="working"
      :disabled="busy"
    /><button
      type="button"
      class="flex min-h-11 w-full items-center justify-center text-center text-xs font-medium text-primary hover:underline sm:min-h-0 sm:py-1"
      :disabled="busy"
      @click="restart"
    >
      {{ t('ui.start_sign_in_again') }}
    </button>
  </form>
</template>
