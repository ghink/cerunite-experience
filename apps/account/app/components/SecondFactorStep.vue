<!-- Lucian UX/UI Prompt #406 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#406 -->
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
const focused = ref(false)
const guard = useAttemptGuard(() => props.challengeId, clearSecrets)
const recoveryMode = computed(() => code.value.length > 6 || /[^0-9]/.test(code.value))
const digits = computed(() => Array.from({ length: 6 }, (_, index) => code.value[index] ?? ''))
const activeIndex = computed(() => Math.min(5, code.value.length))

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
  <div class="ux">
    <form class="space-y-5" @submit.prevent="submit">
      <label class="field"
        >{{ t('ui.authenticator_code_recovery_code') }}
        <div class="relative">
          <input
            ref="codeInput"
            v-model.trim="code"
            class="input mono text-lg tracking-widest"
            :class="{ 'u406-overlay': !recoveryMode }"
            autocomplete="one-time-code"
            required
            autofocus
            placeholder="000000"
            maxlength="32"
            @focus="focused = true"
            @blur="focused = false"
          />
          <div v-if="!recoveryMode" class="u406-mfa-row" aria-hidden="true">
            <div
              v-for="(digit, index) in digits"
              :key="index"
              class="u406-mfa-box"
              :class="{
                'is-fill': !!digit,
                'is-cur': focused && index === activeIndex,
              }"
            >
              <span>{{ digit }}</span>
            </div>
          </div>
        </div>
      </label>
      <FormFeedback :error="error" />
      <StepSubmit :label="t('ui.verify_and_continue')" :working="working" :disabled="busy" />
    </form>
    <button type="button" class="btn btn-ghost mt-3 w-full" :disabled="busy" @click="restart">
      {{ t('ui.start_sign_in_again') }}
    </button>
  </div>
</template>
<style scoped>
.u406-overlay {
  position: absolute;
  inset: 0;
  z-index: 2;
  opacity: 0;
  min-height: 52px;
  cursor: text;
}
.u406-mfa-row {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 8px;
  pointer-events: none;
}
.u406-mfa-box {
  height: 52px;
  display: grid;
  place-items: center;
  border-radius: 12px;
  background: var(--ux-surface);
  box-shadow: inset 0 0 0 1px var(--ux-line-2);
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-variant-numeric: tabular-nums;
  font-size: 21px;
  font-weight: 650;
  color: var(--ux-ink);
  transition:
    box-shadow 0.2s var(--ux-ease),
    background-color 0.2s var(--ux-ease);
}
.u406-mfa-box.is-fill {
  background: var(--ux-surface-2);
  box-shadow: inset 0 0 0 1px var(--ux-ink-3);
}
.u406-mfa-box.is-cur {
  box-shadow:
    inset 0 0 0 1.5px var(--ux-accent),
    0 0 0 4px var(--ux-accent-soft);
}
</style>
