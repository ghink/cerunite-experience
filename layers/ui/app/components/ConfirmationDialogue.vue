<script setup lang="ts">
// cspell:ignore dialog
const { t } = useLocale()
const { pending, answer } = useConfirmation()
const modal = ref<Pick<HTMLDialogElement, 'open' | 'showModal' | 'close'> | null>(null)
const decline = ref<HTMLButtonElement | null>(null)
const phraseInput = ref<HTMLInputElement | null>(null)
const entered = ref('')
const ready = computed(() => !pending.value?.phrase || entered.value === pending.value.phrase)

/** 打开或关闭当前决策的本地模态窗口，并将焦点置于安全控件上 */
async function present(decision: typeof pending.value) {
  entered.value = ''
  if (!decision) {
    if (modal.value?.open) modal.value.close()
    return
  }

  // 等对话框渲染后再设置焦点，须输入确认词时定位到输入框，其余情况默认选中取消
  await nextTick()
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
    <form v-if="pending" class="modal-box space-y-4" @submit.prevent="accept">
      <h2 id="confirmation-title" class="section-title">{{ pending.title }}</h2>
      <p id="confirmation-message" class="text-sm leading-relaxed">{{ pending.message }}</p>
      <label v-if="pending.phrase" class="field"
        >{{ pending.phraseLabel || t('ui.enter_the_following_text_to_confirm')
        }}<input
          ref="phraseInput"
          v-model.trim="entered"
          class="input mono"
          autocomplete="off"
          spellcheck="false"
          :placeholder="pending.phrase"
          required
      /></label>
      <div class="flex flex-wrap justify-end gap-3">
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
