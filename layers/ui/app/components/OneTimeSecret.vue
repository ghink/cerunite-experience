<!-- Lucian UX/UI Prompt #008 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#008 -->
<script setup lang="ts">
const { t } = useLocale()
/** 接收一次显示的秘密信息，包含展示该信息的文本以及可选的下载名称 */
const props = withDefaults(
  defineProps<{
    value: string
    title: string
    hint: string
    label: string
    filename?: string
    lines?: boolean
    downloadAction?: () => void
    downloadLabel?: string
    heading?: 'h2' | 'h3' | 'h4'
  }>(),
  { heading: 'h2' },
)
/** 表示秘密已存储，可以从此页面移除 */
const emit = defineEmits<{ acknowledged: [] }>()
const reveal = ref(props.lines)
const outcome = ref('')
const failed = ref(false)
const copiedGlow = ref(false)
const saved = ref(false)
const confirmingClose = ref(false)
const panel = ref<HTMLElement>()
let copyAttempt = 0
let glowTimer: ReturnType<typeof setTimeout> | undefined

/** 再次隐藏被替换的秘密，并撤销前一次的结果 */
function conceal() {
  copyAttempt++
  if (glowTimer) clearTimeout(glowTimer)
  copiedGlow.value = false
  saved.value = false
  confirmingClose.value = false
  reveal.value = props.lines
  outcome.value = ''
  failed.value = false
}

/** 将焦点移动到新颁发的凭据的标题上 */
function focusPanel() {
  if (props.value) panel.value?.focus()
}

// 凭据变化时先遮住旧值，界面刷新后再把焦点移回凭据区域
watch(() => props.value, conceal, { flush: 'sync' })
watch(() => props.value, focusPanel, { flush: 'post' })
onMounted(focusPanel)
onScopeDispose(() => {
  copyAttempt++
  if (glowTimer) clearTimeout(glowTimer)
})

/** 复制秘密信息，并在控制项旁边显示结果 */
async function copy() {
  const attempt = ++copyAttempt
  let copied = true
  try {
    await navigator.clipboard.writeText(props.value)
  } catch {
    copied = false
  }

  // 剪贴板写入可能晚于下一次复制，只有最近一次尝试可以更新结果提示
  if (attempt !== copyAttempt) return
  failed.value = !copied
  outcome.value = copied
    ? t('ui.copied_store_it_somewhere_safe_now')
    : t('ui.copying_failed_show_the_value_and_copy_it_by_hand')
  if (copied) {
    saved.value = true
    confirmingClose.value = false
    if (glowTimer) clearTimeout(glowTimer)
    copiedGlow.value = true
    glowTimer = setTimeout(() => {
      copiedGlow.value = false
    }, 1800)
  } else {
    copiedGlow.value = false
  }
}

/** 将秘密信息保存为本地文本文件 */
function download() {
  copyAttempt++
  if (props.downloadAction) props.downloadAction()
  else {
    const content = new Blob([props.value], { type: 'text/plain;charset=utf-8' })
    saveFile(content, props.filename || 'secret.txt')
  }
  saved.value = true
  confirmingClose.value = false
  failed.value = false
  outcome.value = t('ui.downloaded_move_the_file_somewhere_safe')
}

/** 在用户尚未复制或下载前要求二次确认，防止双击误关丢失明文 */
function requestClose() {
  if (saved.value) {
    confirmingClose.value = false
    emit('acknowledged')
    return
  }
  confirmingClose.value = true
}

/** 确认放弃未复制的明文并关闭面板 */
function confirmClose() {
  confirmingClose.value = false
  emit('acknowledged')
}
</script>
<template>
  <section
    v-if="value"
    ref="panel"
    class="one-time-secret ux u008-wrap mb-6 space-y-4 rounded-2xl border border-warning/40 bg-warning-soft p-5 sm:p-6"
    :class="{ 'is-copied': copiedGlow }"
    :aria-label="title"
    tabindex="-1"
  >
    <div class="flex items-start justify-between gap-3">
      <div>
        <component :is="heading" class="section-title">{{ title }}</component>
        <p class="mt-1.5 text-sm leading-relaxed">{{ hint }}</p>
      </div>
      <span class="pill pill-warn shrink-0">{{ t('ui.shown_only_once') }}</span>
    </div>
    <div
      v-if="lines && reveal"
      class="u008-surface rounded-xl border border-base-300 bg-base-100 p-4"
    >
      <pre class="mono u008-code whitespace-pre-wrap text-sm leading-7" translate="no">{{
        value
      }}</pre>
    </div>
    <label v-if="!lines" class="field"
      >{{ label }}
      <div class="u008-box">
        <input
          :value="value"
          :type="reveal ? 'text' : 'password'"
          class="input mono u008-input bg-base-100"
          readonly
          autocomplete="off"
          spellcheck="false"
          translate="no"
        />
      </div>
    </label>
    <slot />
    <div class="flex flex-wrap items-center gap-2.5">
      <button
        type="button"
        class="btn btn-outline min-h-10 bg-base-100 sm:btn-sm sm:min-h-0"
        :aria-pressed="reveal"
        @click="reveal = !reveal"
      >
        {{ reveal ? t('ui.hide_2') : t('ui.show') }}
      </button>
      <button
        type="button"
        class="btn btn-primary u008-copy-btn min-h-10 sm:btn-sm sm:min-h-0"
        @click="copy"
      >
        <span class="u008-ic" aria-hidden="true">
          <svg class="u008-cp" viewBox="0 0 24 24">
            <rect x="8.5" y="8.5" width="11" height="11" rx="2.5" />
            <path d="M15.5 8.5V6.5a2 2 0 0 0-2-2h-7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h2" />
          </svg>
          <svg class="u008-ok" viewBox="0 0 24 24">
            <path d="M5.5 12.5l4.2 4.2L18.5 8" />
          </svg>
        </span>
        <span>{{ copiedGlow ? t('ui.copied') : t('ui.copy') }}</span>
      </button>
      <button
        v-if="filename || downloadAction"
        type="button"
        class="btn btn-outline min-h-10 bg-base-100 sm:btn-sm sm:min-h-0"
        @click="download"
      >
        {{ downloadLabel || t('ui.download') }}
      </button>
      <button
        type="button"
        class="btn btn-ghost ml-auto min-h-10 sm:btn-sm sm:min-h-0"
        @click="requestClose"
      >
        {{ t('ui.saved_close') }}
      </button>
    </div>
    <div
      v-if="confirmingClose"
      role="alert"
      class="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-error/30 bg-base-100 px-4 py-3 text-xs"
    >
      <span class="font-medium text-error">{{ t('ui.one_time_secret_unsaved_warning') }}</span>
      <div class="flex items-center gap-2">
        <button
          type="button"
          class="btn btn-ghost min-h-10 sm:btn-xs sm:min-h-0"
          @click="confirmingClose = false"
        >
          {{ t('ui.cancel') }}
        </button>
        <button
          type="button"
          data-confirm-close
          class="btn btn-error min-h-10 sm:btn-xs sm:min-h-0"
          @click="confirmClose"
        >
          {{ t('ui.discard_and_close') }}
        </button>
      </div>
    </div>
    <p class="text-xs font-medium" :class="failed ? 'text-error' : 'muted'" role="status">
      {{ outcome }}
    </p>
  </section>
</template>
<style scoped>
.u008-box,
.u008-surface {
  position: relative;
  overflow: hidden;
  border-radius: 0.75rem;
  transition: box-shadow 0.45s var(--ux-ease);
}
.u008-box::after,
.u008-surface::after {
  content: '';
  position: absolute;
  inset: 0;
  background: linear-gradient(
    100deg,
    transparent 20%,
    color-mix(in srgb, var(--ux-mint) 28%, transparent) 50%,
    transparent 80%
  );
  transform: translateX(-110%);
  pointer-events: none;
}
.u008-wrap.is-copied .u008-box::after,
.u008-wrap.is-copied .u008-surface::after {
  animation: u008-sweep 0.7s var(--ux-ease);
}
@keyframes u008-sweep {
  to {
    transform: translateX(110%);
  }
}
.u008-wrap.is-copied .u008-box,
.u008-wrap.is-copied .u008-surface {
  box-shadow: 0 0 0 2px var(--ux-mint);
}
.u008-ic {
  position: relative;
  display: inline-grid;
  place-items: center;
  width: 16px;
  height: 16px;
}
.u008-ic svg {
  position: absolute;
  width: 16px;
  height: 16px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.9;
  stroke-linecap: round;
  stroke-linejoin: round;
  transition:
    opacity 0.25s var(--ux-ease),
    transform 0.45s var(--ux-spring);
}
.u008-ok {
  opacity: 0;
  transform: scale(0.4) rotate(-30deg);
}
.u008-ok path {
  stroke-width: 2.6;
  stroke-dasharray: 22;
  stroke-dashoffset: 22;
  transition: stroke-dashoffset 0.38s var(--ux-ease) 0.1s;
}
.u008-wrap.is-copied .u008-cp {
  opacity: 0;
  transform: scale(0.4) rotate(30deg);
}
.u008-wrap.is-copied .u008-ok {
  opacity: 1;
  transform: none;
}
.u008-wrap.is-copied .u008-ok path {
  stroke-dashoffset: 0;
}
@media (prefers-reduced-motion: reduce) {
  .u008-wrap.is-copied .u008-box::after,
  .u008-wrap.is-copied .u008-surface::after {
    animation: none;
  }
  .u008-ic svg,
  .u008-ok path,
  .u008-box,
  .u008-surface {
    transition: none;
  }
}
</style>
