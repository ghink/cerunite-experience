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
const digits = computed(() => {
  const clean = code.value.replace(/\s+/g, '')
  return Array.from({ length: 6 }, (_, index) => clean[index] ?? '')
})
const activeIndex = computed(() => Math.min(5, code.value.replace(/\s+/g, '').length))

/** 处理整段粘贴，保留前导零并自动去除空白与非数字分隔符 */
function onPaste(event: ClipboardEvent) {
  const pasted = event.clipboardData?.getData('text')
  if (!pasted) return
  const numeric = pasted.replace(/\D/g, '').slice(0, 6)
  if (!numeric) return
  event.preventDefault()
  code.value = numeric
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
          class="btn btn-outline btn-sm border-base-300 text-xs tabular-nums"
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
          v-model.trim="code"
          class="u406-native mono"
          :placeholder="t('ui.enter_verification_code')"
          autocomplete="one-time-code"
          inputmode="numeric"
          :required="requested"
          maxlength="12"
          @focus="focused = true"
          @blur="focused = false"
          @paste="onPaste"
        />
        <div class="u406-row" aria-hidden="true">
          <div
            v-for="(digit, index) in digits"
            :key="index"
            class="u406-b"
            :class="{
              'is-fill': !!digit,
              'is-cur': focused && index === activeIndex,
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
  border-radius: 12px;
  background: var(--ux-surface);
  box-shadow: inset 0 0 0 1px var(--ux-line-2);
  transition:
    box-shadow 0.2s var(--ux-ease),
    background-color 0.2s var(--ux-ease);
}
.u406-b.is-fill {
  background: var(--ux-surface-2);
  box-shadow: inset 0 0 0 1px var(--ux-ink-3);
}
.u406-b.is-cur {
  box-shadow:
    inset 0 0 0 1.5px var(--ux-accent),
    0 0 0 4px var(--ux-accent-soft);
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
  animation: u406-pop 0.38s var(--ux-spring);
}
@keyframes u406-pop {
  from {
    opacity: 0;
    transform: translateY(8px) scale(0.5);
  }
}
</style>
