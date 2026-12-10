<script setup lang="ts">
const { t } = useLocale()
const { items, dismiss, pause, resume } = useToasts()
const target = shallowRef<HTMLElement | string>('body')
let observer: MutationObserver | undefined
onMounted(() => {
  // 针对活动模态，以提供可见且可操作的反馈
  const sync = () => {
    const modals = Array.from(document.querySelectorAll<HTMLDialogElement>('dialog[open]'))
    target.value = modals.at(-1) ?? 'body'
  }
  sync()
  observer = new MutationObserver(sync)
  observer.observe(document.body, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['open'],
  })
})
onBeforeUnmount(() => observer?.disconnect())
/** 当焦点离开时，继续中断 */
function blur(event: FocusEvent, id: number) {
  if (!(event.currentTarget as HTMLElement).contains(event.relatedTarget as Node | null))
    resume(id, 'focus')
}
</script>
<template>
  <Teleport :to="target">
    <div class="feedback-toasts" role="region" :aria-label="t('ui.notifications')">
      <TransitionGroup name="feedback-toast" tag="div" class="feedback-toast-stack">
        <div
          v-for="item in items"
          :key="item.id"
          class="feedback-toast"
          :class="`feedback-toast-${item.kind}`"
          :role="item.kind === 'error' ? 'alert' : 'status'"
          aria-atomic="true"
          @mouseenter="pause(item.id, 'pointer')"
          @mouseleave="resume(item.id, 'pointer')"
          @focusin="pause(item.id, 'focus')"
          @focusout="blur($event, item.id)"
        >
          <AppIcon
            :name="item.kind === 'error' ? 'alert' : 'check'"
            :size="20"
            class="mt-0.5 shrink-0"
            aria-hidden="true"
          />
          <p class="min-w-0 flex-1 whitespace-pre-wrap break-words">{{ item.message }}</p>
          <button
            type="button"
            class="feedback-toast-close"
            :aria-label="t('ui.dismiss_notification')"
            @click="dismiss(item.id)"
          >
            <AppIcon name="close" :size="18" />
          </button>
        </div>
      </TransitionGroup>
    </div>
  </Teleport>
</template>
