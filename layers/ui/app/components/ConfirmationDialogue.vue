<!-- Lucian UX/UI Prompt #269 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#269 -->
<script setup lang="ts">
// cspell:ignore dialog
const { t } = useLocale()
const { pending, answer } = useConfirmation()
const modal = ref<Pick<HTMLDialogElement, 'open' | 'showModal' | 'close'> | null>(null)
const decline = ref<HTMLButtonElement | null>(null)
const phraseInput = ref<HTMLInputElement | null>(null)
const entered = ref('')
const shaking = ref(false)
const ready = computed(() => !pending.value?.phrase || entered.value === pending.value.phrase)
const phraseChars = computed(() => Array.from(pending.value?.phrase ?? ''))
const matchedPrefix = computed(() => {
  const target = phraseChars.value
  const value = Array.from(entered.value)
  let count = 0
  while (count < value.length && count < target.length && value[count] === target[count]) {
    count++
  }
  return count
})

watch(entered, (value, previous) => {
  const target = pending.value?.phrase
  if (!target) return
  const currentChars = Array.from(value)
  const previousChars = Array.from(previous)
  if (currentChars.length > previousChars.length && matchedPrefix.value < currentChars.length) {
    shaking.value = false
    void nextTick(() => {
      phraseInput.value?.getBoundingClientRect()
      shaking.value = true
    })
  }
})

/** 打开或关闭当前决策的本地模态窗口，并将焦点置于安全控件上 */
async function present(decision: typeof pending.value) {
  entered.value = ''
  shaking.value = false
  if (!decision) {
    if (modal.value?.open) modal.value.close()
    return
  }

  // 等对话框渲染后再设置焦点，须输入确认词时定位到输入框，其余情况默认选中取消
  await nextTick()
  if (pending.value !== decision) return
  if (!modal.value?.open) modal.value?.showModal()
  if (decision.phrase) phraseInput.value?.focus()
  else decline.value?.focus()
}
watch(pending, present, { immediate: true })

/** 通过对话驳回控制机制来否决当前的决策 */
function declineDecision() {
  answer(false)
}

/** 在输入所有所需文本后确认决策 */
function accept() {
  if (ready.value) answer(true)
}
</script>
<template>
  <AppDialogue
    ref="modal"
    labelled-by="confirmation-title"
    aria-describedby="confirmation-message"
    :dismiss="declineDecision"
    @close="answer(false)"
  >
    <form v-if="pending" class="modal-box ux u269-box space-y-4" @submit.prevent="accept">
      <div class="flex items-center gap-2.5">
        <span v-if="pending.danger" class="u269-badge" aria-hidden="true">!</span>
        <h2 id="confirmation-title" class="section-title">{{ pending.title }}</h2>
      </div>
      <p id="confirmation-message" class="text-sm leading-relaxed text-muted">
        {{ pending.message }}
      </p>
      <div v-if="pending.phrase" class="space-y-2.5">
        <div class="u269-nm mono" translate="no">
          <span class="sr-only">{{ pending.phrase }}</span>
          <span
            v-for="(ch, index) in phraseChars"
            :key="index"
            aria-hidden="true"
            :class="{ 'is-ok': index < matchedPrefix }"
            >{{ ch }}</span
          >
        </div>
        <label class="field"
          >{{ pending.phraseLabel || t('ui.enter_the_following_text_to_confirm')
          }}<input
            ref="phraseInput"
            v-model.trim="entered"
            name="confirmation_phrase"
            class="input mono"
            :class="{ 'u269-shake': shaking }"
            autocomplete="off"
            spellcheck="false"
            translate="no"
            :placeholder="pending.phrase"
            required
            @animationend="shaking = false"
        /></label>
      </div>
      <div class="flex flex-wrap justify-end gap-3 pt-1">
        <button ref="decline" type="button" class="btn btn-ghost" @click="answer(false)">
          {{ t('ui.cancel') }}
        </button>
        <button
          type="submit"
          class="btn"
          :class="pending.danger ? 'btn-error' : 'btn-primary'"
          :disabled="!ready"
        >
          {{ pending.action }}
        </button>
      </div>
    </form>
  </AppDialogue>
</template>
<style scoped>
.u269-badge {
  display: inline-grid;
  place-items: center;
  width: 26px;
  height: 26px;
  flex-shrink: 0;
  border-radius: 8px;
  background: var(--ui-error-soft);
  color: var(--color-error);
  font-size: 14px;
  font-weight: 800;
}
.u269-nm {
  display: inline-flex;
  flex-wrap: wrap;
  padding: 5px 10px;
  border-radius: 8px;
  background: var(--color-base-200);
  font-size: 13px;
  font-weight: 700;
  color: var(--ui-muted);
  letter-spacing: 0.02em;
}
.u269-nm span {
  transition: color 0.15s;
}
.u269-nm span.is-ok {
  color: var(--color-error);
}
.u269-shake {
  animation: u269-sh 0.35s;
}
@keyframes u269-sh {
  25%,
  75% {
    transform: translateX(-4px);
  }
  50% {
    transform: translateX(4px);
  }
}
@media (prefers-reduced-motion: reduce) {
  .u269-shake {
    animation: none;
  }
  .u269-nm span {
    transition: none;
  }
}
</style>
