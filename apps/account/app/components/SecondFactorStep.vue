<script setup lang="ts">
/** 接收待处理的第二因素质询以及已接受的代码的继续操作 */
const props = defineProps<{ challengeId: string; complete: AuthenticationContinuation }>()
/** 请求放弃质询并重新开始身份验证 */
const emit = defineEmits<{ restart: [] }>()
const { t } = useLocale()
const sdk = useCeruniteAPI('account')
const { busy, working, error, run } = useAuthenticationStep()
const code = ref('')
const codeInput = ref<HTMLInputElement>()
const guard = useAttemptGuard(() => props.challengeId, clearSecrets)

/** 清除输入的代码和之前尝试的结果 */
function clearSecrets() {
  code.value = ''
  error.value = ''
}

/** 验证输入的代码，并基于结果继续流程 */
async function submit() {
  await run(
    () =>
      guard.attempt(async (current) => {
        const body = { challenge_id: props.challengeId, code: code.value }
        const result = await sdk.call('postAuthMfa', { body })
        if (!current()) return
        code.value = ''
        await props.complete(result)
      }),
    () => codeInput.value?.focus(),
  )
}

/** 在验证步骤空闲时重新启动登录过程 */
function restart() {
  if (busy.value) return
  guard.invalidate()
  emit('restart')
}
</script>
<template>
  <div>
    <form class="space-y-5" @submit.prevent="submit">
      <label class="field"
        >{{ t('ui.authenticator_code_recovery_code')
        }}<input
          ref="codeInput"
          v-model.trim="code"
          class="input mono text-lg tracking-widest"
          autocomplete="one-time-code"
          required
          autofocus
          placeholder="000000"
          maxlength="32"
      /></label>
      <FormFeedback :error="error" />
      <StepSubmit :label="t('ui.verify_and_continue')" :working="working" :disabled="busy" />
    </form>
    <button type="button" class="btn btn-ghost mt-3 w-full" :disabled="busy" @click="restart">
      {{ t('ui.start_sign_in_again') }}
    </button>
  </div>
</template>
