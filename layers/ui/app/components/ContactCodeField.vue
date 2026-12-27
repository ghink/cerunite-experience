<!-- Lucian UX/UI Prompt #406 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#406 -->
<script setup lang="ts">
/** 绑定输入的验证代码 */
const code = defineModel<string>({ required: true })
/** 接收是否请求了代码、重新发送延迟（以秒为单位）、投递通知以及请求控制的状态 */
defineProps<{
  requested: boolean
  cooldown: number
  notice: string
  sending?: boolean
  disabled?: boolean
}>()
/** 请求发送验证码 */
const emit = defineEmits<{ send: [] }>()
const { t } = useLocale()
const id = useId()
const input = ref<HTMLInputElement | null>(null)
const request = ref<HTMLButtonElement | null>(null)
const focused = ref(false)
const composing = ref(false)
const selectionStart = ref(0)
const selectionEnd = ref(0)

/** 将全角数字归一化为半角数字，统一清理空白并限制在 6 位 */
function sanitise(value: string) {
  return value
    .replace(/[０-９]/g, (char) => String.fromCharCode(char.charCodeAt(0) - 0xfee0))
    .replace(/\s+/g, '')
    .slice(0, 6)
}

const cleanCode = computed(() => sanitise(code.value))
const digits = computed(() => Array.from({ length: 6 }, (_, index) => cleanCode.value[index] ?? ''))

watch(cleanCode, (next) => {
  const len = next.length
  if (selectionStart.value > len) selectionStart.value = len
  if (selectionEnd.value > len) selectionEnd.value = len
})

/** 同步原生输入框的光标与选区位置到 6 格视觉状态 */
function syncSelection() {
  const el = input.value
  if (!el) return
  const len = cleanCode.value.length
  const start = el.selectionStart ?? len
  const end = el.selectionEnd ?? start
  selectionStart.value = Math.min(len, Math.max(0, start))
  selectionEnd.value = Math.min(len, Math.max(selectionStart.value, end))
}

/** 当前高亮激活的格子索引 */
const activeIndex = computed(() =>
  Math.min(5, Math.min(cleanCode.value.length, selectionStart.value)),
)

/** 判断某个格子是否处于文本选中范围内 */
function isSelected(index: number) {
  return (
    focused.value &&
    selectionEnd.value > selectionStart.value &&
    index >= selectionStart.value &&
    index < selectionEnd.value
  )
}

/** 拦截并清洗用户输入，阻止超长字符与中间空格进入模型 */
function onInput(event: Event) {
  if (composing.value) return
  const target = event.target as HTMLInputElement
  const rawCaret = target.selectionStart ?? target.value.length
  const beforeCaret = sanitise(target.value.slice(0, rawCaret)).length
  const cleaned = sanitise(target.value)
  if (target.value !== cleaned) {
    target.value = cleaned
    target.setSelectionRange(beforeCaret, beforeCaret)
  }
  code.value = cleaned
  void nextTick(syncSelection)
}

/** 输入法合成结束时再执行清洗 */
function onCompositionEnd(event: CompositionEvent) {
  composing.value = false
  onInput(event)
}

/** 处理整段粘贴，保留前导零并过滤空白与非数字分隔符 */
function onPaste(event: ClipboardEvent) {
  event.preventDefault()
  const pasted = event.clipboardData?.getData('text') || ''
  const normalised = pasted.replace(/[０-９]/g, (char) =>
    String.fromCharCode(char.charCodeAt(0) - 0xfee0),
  )
  const numeric = normalised.replace(/\D/g, '').slice(0, 6)
  if (!numeric) return
  code.value = numeric
  if (input.value) {
    input.value.value = numeric
    input.value.setSelectionRange(numeric.length, numeric.length)
  }
  syncSelection()
}

/** 聚焦时同步真实光标位置 */
function onFocus() {
  focused.value = true
  void nextTick(syncSelection)
}

/** 将焦点移动到代码字段 */
function focus() {
  input.value?.focus()
}

/** 将焦点移动到请求代码的控件 */
function focusRequest() {
  request.value?.focus()
}
/** 提供在领域内移动焦点的方法 */
defineExpose({ focus, focusRequest })
</script>
<template>
  <div class="ux u406-field">
    <div class="field">
      <div class="flex items-center justify-between gap-2">
        <label :for="id">{{ t('ui.verification_code') }}</label>
        <button
          ref="request"
          class="btn btn-outline min-h-10 border-base-300 text-xs tabular-nums sm:btn-sm sm:min-h-0"
          type="button"
          :disabled="disabled || cooldown > 0"
          @click="emit('send')"
        >
          <span v-if="sending" class="loading loading-spinner loading-xs" />{{
            cooldown ? t('ui.resend_in_0_seconds', { 0: cooldown }) : t('ui.get_code')
          }}
        </button>
      </div>
      <div class="u406-wrap" :class="{ 'is-focused': focused }">
        <input
          :id="id"
          ref="input"
          :value="cleanCode"
          name="verification_code"
          class="u406-native mono"
          :placeholder="t('ui.enter_verification_code')"
          autocomplete="one-time-code"
          inputmode="numeric"
          spellcheck="false"
          translate="no"
          :required="requested"
          maxlength="6"
          @compositionstart="composing = true"
          @compositionend="onCompositionEnd"
          @input="onInput"
          @focus="onFocus"
          @blur="focused = false"
          @keyup="syncSelection"
          @click="syncSelection"
          @select="syncSelection"
          @paste="onPaste"
        />
        <div class="u406-row" aria-hidden="true">
          <div
            v-for="(digit, index) in digits"
            :key="index"
            class="u406-b"
            :class="{
              'is-fill': !!digit,
              'is-sel': isSelected(index),
              'is-cur': focused && selectionEnd === selectionStart && index === activeIndex,
            }"
          >
            <span :key="`${index}-${digit}`" class="u406-g" :class="{ 'is-pop': !!digit }">{{
              digit
            }}</span>
          </div>
        </div>
      </div>
    </div>
    <DeliveryNotice :message="notice" />
  </div>
</template>
<style scoped>
.u406-wrap {
  position: relative;
}
.u406-native {
  position: absolute;
  inset: 0;
  z-index: 2;
  width: 100%;
  height: 100%;
  opacity: 0;
  cursor: text;
  font-size: 16px;
}
.u406-row {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 8px;
  pointer-events: none;
}
.u406-b {
  position: relative;
  height: 52px;
  border: 1px solid var(--ux-line-2);
  border-radius: 12px;
  background: var(--ux-surface);
  transition:
    border-color 0.16s var(--ease-out),
    box-shadow 0.16s var(--ease-out),
    background-color 0.16s var(--ease-out);
}
.u406-b.is-fill {
  background: var(--ux-surface-2);
  border-color: var(--ux-ink-3);
}
.u406-b.is-sel {
  background: var(--ux-accent-soft);
  border-color: var(--ux-accent);
}
.u406-b.is-cur {
  border-color: var(--ux-accent);
  box-shadow: 0 0 0 3px var(--ux-accent-soft);
  outline: 2px solid transparent;
  outline-offset: 2px;
}
.u406-g {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  font-size: 21px;
  font-weight: 650;
  font-variant-numeric: tabular-nums;
  color: var(--ux-ink);
}
.u406-g.is-pop {
  animation: u406-pop 0.16s var(--ease-out);
}
@keyframes u406-pop {
  from {
    opacity: 0.4;
    transform: translateY(3px) scale(0.92);
  }
}
@media (forced-colors: active) {
  .u406-b {
    border-color: CanvasText;
  }
  .u406-b.is-cur {
    border-color: Highlight;
    outline: 2px solid Highlight;
  }
}
@media (prefers-reduced-motion: reduce) {
  .u406-g.is-pop {
    animation: none;
  }
  .u406-b {
    transition: none;
  }
}
</style>
