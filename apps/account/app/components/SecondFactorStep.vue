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
const selectionStart = ref(0)
const selectionEnd = ref(0)
const guard = useAttemptGuard(() => props.challengeId, clearSecrets)
const recoveryMode = computed(() => code.value.length > 6 || /[^0-9]/.test(code.value))
const digits = computed(() => Array.from({ length: 6 }, (_, index) => code.value[index] ?? ''))
const activeIndex = computed(() => Math.min(5, Math.min(code.value.length, selectionStart.value)))

watch(code, (next) => {
  const len = next.length
  if (selectionStart.value > len) selectionStart.value = len
  if (selectionEnd.value > len) selectionEnd.value = len
})

/** 同步光标与选区范围到 6 格验证器视图 */
function syncSelection() {
  const el = codeInput.value
  if (!el) return
  const len = code.value.length
  const start = el.selectionStart ?? len
  const end = el.selectionEnd ?? start
  selectionStart.value = Math.min(len, Math.max(0, start))
  selectionEnd.value = Math.min(len, Math.max(selectionStart.value, end))
}

/** 粘贴含空格的 6 位验证器数字（如 "123 456"）时去掉空白，避免误切换恢复码模式 */
function onPaste(event: ClipboardEvent) {
  const pasted = event.clipboardData?.getData('text') || ''
  const compact = pasted.replace(/\s+/g, '')
  if (/^\d{1,6}$/.test(compact) && compact !== pasted.trim()) {
    event.preventDefault()
    code.value = compact
    void nextTick(syncSelection)
  }
}

/** 判断指定格是否处于选区内 */
function isSelected(index: number) {
  return (
    focused.value &&
    selectionEnd.value > selectionStart.value &&
    index >= selectionStart.value &&
    index < selectionEnd.value
  )
}

/** 清除输入的代码和之前尝试的结果 */
function clearSecrets() {
  code.value = ''
  selectionStart.value = 0
  selectionEnd.value = 0
  error.value = ''
}

/** 聚焦输入框并同步光标位置 */
function onFocus() {
  focused.value = true
  void nextTick(syncSelection)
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
        <div class="relative min-h-[52px]">
          <input
            ref="codeInput"
            v-model.trim="code"
            name="mfa_code"
            class="input mono min-h-[52px] text-lg tracking-widest"
            :class="{ 'u406-overlay': !recoveryMode }"
            autocomplete="one-time-code"
            spellcheck="false"
            translate="no"
            required
            placeholder="000000"
            maxlength="32"
            @focus="onFocus"
            @blur="focused = false"
            @paste="onPaste"
            @input="syncSelection"
            @keyup="syncSelection"
            @click="syncSelection"
            @select="syncSelection"
          />
          <div v-if="!recoveryMode" class="u406-mfa-row" aria-hidden="true">
            <div
              v-for="(digit, index) in digits"
              :key="index"
              class="u406-mfa-box"
              :class="{
                'is-fill': !!digit,
                'is-sel': isSelected(index),
                'is-cur': focused && selectionEnd === selectionStart && index === activeIndex,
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
  border: 1px solid var(--ux-line-2);
  border-radius: 12px;
  background: var(--ux-surface);
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-variant-numeric: tabular-nums;
  font-size: 21px;
  font-weight: 650;
  color: var(--ux-ink);
  transition:
    border-color 0.16s var(--ease-out),
    box-shadow 0.16s var(--ease-out),
    background-color 0.16s var(--ease-out);
}
.u406-mfa-box.is-fill {
  background: var(--ux-surface-2);
  border-color: var(--ux-ink-3);
}
.u406-mfa-box.is-sel {
  background: var(--ux-accent-soft);
  border-color: var(--ux-accent);
}
.u406-mfa-box.is-cur {
  border-color: var(--ux-accent);
  box-shadow: 0 0 0 3px var(--ux-accent-soft);
  outline: 2px solid transparent;
  outline-offset: 2px;
}
@media (forced-colors: active) {
  .u406-mfa-box {
    border-color: CanvasText;
  }
  .u406-mfa-box.is-cur {
    border-color: Highlight;
    outline: 2px solid Highlight;
  }
}
@media (prefers-reduced-motion: reduce) {
  .u406-mfa-box {
    transition: none;
  }
}
</style>
