<script setup lang="ts">
const { t } = useLocale()
/** 接收一次显示的秘密信息，包含展示该信息的文本以及可选的下载名称 */
const props = defineProps<{
  value: string
  title: string
  hint: string
  label: string
  filename?: string
  lines?: boolean
  downloadAction?: () => void
  downloadLabel?: string
}>()
/** 表示秘密已存储，可以从此页面移除 */
const emit = defineEmits<{ acknowledged: [] }>()
const reveal = ref(props.lines)
const outcome = ref('')
const failed = ref(false)
const panel = ref<HTMLElement>()
let copyAttempt = 0

/** 再次隐藏被替换的秘密，并撤销前一次的结果 */
function conceal() {
  copyAttempt++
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
onScopeDispose(() => copyAttempt++)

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
}

/** 将秘密信息保存为本地文本文件 */
function download() {
  copyAttempt++
  if (props.downloadAction) props.downloadAction()
  else {
    const content = new Blob([props.value], { type: 'text/plain;charset=utf-8' })
    saveFile(content, props.filename || 'secret.txt')
  }
  failed.value = false
  outcome.value = t('ui.downloaded_move_the_file_somewhere_safe')
}
</script>
<template>
  <section
    v-if="value"
    ref="panel"
    class="one-time-secret mb-6 space-y-4 rounded-xl border border-warning/40 bg-warning-soft p-5"
    :aria-label="title"
    tabindex="-1"
  >
    <h2 class="section-title">{{ title }}</h2>
    <p class="text-sm leading-relaxed">{{ hint }}</p>
    <pre v-if="lines && reveal" class="mono whitespace-pre-wrap">{{ value }}</pre>
    <label v-if="!lines" class="field"
      >{{ label
      }}<input
        :value="value"
        :type="reveal ? 'text' : 'password'"
        class="input mono bg-base-100"
        readonly
        autocomplete="off"
        spellcheck="false"
    /></label>
    <slot />
    <div class="flex flex-wrap gap-3">
      <button
        type="button"
        class="btn btn-outline btn-sm bg-base-100"
        :aria-pressed="reveal"
        @click="reveal = !reveal"
      >
        {{ reveal ? t('ui.hide_2') : t('ui.show') }}
      </button>
      <button type="button" class="btn btn-primary btn-sm" @click="copy">{{ t('ui.copy') }}</button>
      <button
        v-if="filename || downloadAction"
        type="button"
        class="btn btn-outline btn-sm bg-base-100"
        @click="download"
      >
        {{ downloadLabel || t('ui.download') }}
      </button>
      <button type="button" class="btn btn-ghost btn-sm" @click="emit('acknowledged')">
        {{ t('ui.saved_close') }}
      </button>
    </div>
    <p class="text-xs" :class="failed ? 'text-error' : 'muted'" role="status">{{ outcome }}</p>
  </section>
</template>
