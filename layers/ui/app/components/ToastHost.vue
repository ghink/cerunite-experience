<!-- Lucian UX/UI Prompt #435 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#435 -->
<script setup lang="ts">
const { t } = useLocale()
const { items, dismiss, pause, resume } = useToasts()
const target = shallowRef<HTMLElement | string>('body')
const pausedIds = reactive(new Set<number>())
const dragOffsets = reactive<Record<number, number>>({})
const dragStart = new Map<number, { x: number; t: number }>()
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

/** 暂停通知倒计时并标记视觉进度条暂停 */
function hold(id: number, reason: 'pointer' | 'focus') {
  pausedIds.add(id)
  pause(id, reason)
}

/** 恢复通知倒计时 */
function release(id: number, reason: 'pointer' | 'focus') {
  pausedIds.delete(id)
  resume(id, reason)
}

/** 当焦点离开时，继续中断 */
function blur(event: FocusEvent, id: number) {
  if (!(event.currentTarget as HTMLElement).contains(event.relatedTarget as Node | null))
    release(id, 'focus')
}

/** 支持轻扫手势关闭通知 */
function onPointerDown(event: PointerEvent, id: number) {
  if (event.button !== 0) return
  if ((event.target as HTMLElement | null)?.closest('button')) return
  dragStart.set(id, { x: event.clientX, t: event.timeStamp })
  dragOffsets[id] = 0
  try {
    ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
  } catch {
    // 某些环境不支持指针捕获
  }
}

/** 更新滑动偏移 */
function onPointerMove(event: PointerEvent, id: number) {
  const start = dragStart.get(id)
  if (!start) return
  dragOffsets[id] = event.clientX - start.x
}

/** 释放滑动，超过阈值或速度时关闭通知 */
function onPointerUp(event: PointerEvent, id: number) {
  const start = dragStart.get(id)
  if (!start) return
  dragStart.delete(id)
  const dx = event.clientX - start.x
  const dt = Math.max(1, event.timeStamp - start.t)
  const velocity = Math.abs(dx) / dt
  if (Math.abs(dx) >= 84 || velocity > 0.55) {
    dragOffsets[id] = 0
    dismiss(id)
    return
  }
  dragOffsets[id] = 0
}
</script>
<template>
  <Teleport :to="target">
    <div class="ux u435-host feedback-toasts" role="region" :aria-label="t('ui.notifications')">
      <TransitionGroup name="feedback-toast" tag="div" class="feedback-toast-stack">
        <div
          v-for="item in items"
          :key="item.id"
          class="feedback-toast u435-toast"
          :class="[`feedback-toast-${item.kind}`, { 'is-paused': pausedIds.has(item.id) }]"
          :style="
            dragOffsets[item.id]
              ? {
                  transform: `translate3d(${dragOffsets[item.id]}px, 0, 0)`,
                  opacity: Math.max(0.35, 1 - Math.abs(dragOffsets[item.id] || 0) / 300),
                }
              : undefined
          "
          :role="item.kind === 'error' ? 'alert' : 'status'"
          aria-atomic="true"
          @mouseenter="hold(item.id, 'pointer')"
          @mouseleave="release(item.id, 'pointer')"
          @focusin="hold(item.id, 'focus')"
          @focusout="blur($event, item.id)"
          @pointerdown="onPointerDown($event, item.id)"
          @pointermove="onPointerMove($event, item.id)"
          @pointerup="onPointerUp($event, item.id)"
          @pointercancel="onPointerUp($event, item.id)"
        >
          <span class="u435-badge" :class="`u435-badge-${item.kind}`" aria-hidden="true">
            <svg v-if="item.kind === 'success'" viewBox="0 0 24 24" class="u435-check">
              <path d="m6 12.5 4 4 8-9" />
            </svg>
            <AppIcon v-else name="alert" :size="14" />
          </span>
          <p class="min-w-0 flex-1 whitespace-pre-wrap break-words font-medium">
            {{ item.message }}
          </p>
          <button
            type="button"
            class="feedback-toast-close"
            :aria-label="t('ui.dismiss_notification')"
            @click="dismiss(item.id)"
          >
            <AppIcon name="close" :size="16" />
          </button>
          <span class="u435-pb" aria-hidden="true">
            <i :style="{ animationDuration: item.kind === 'error' ? '7000ms' : '4000ms' }" />
          </span>
        </div>
      </TransitionGroup>
    </div>
  </Teleport>
</template>
<style scoped>
.u435-toast {
  touch-action: pan-y;
}
.u435-badge {
  display: grid;
  place-items: center;
  flex-shrink: 0;
  width: 22px;
  height: 22px;
  margin-top: 1px;
  border-radius: 999px;
}
.u435-badge-success {
  background: var(--color-success);
  color: var(--color-success-content);
}
.u435-badge-error {
  background: var(--color-error);
  color: var(--color-error-content);
}
.u435-check {
  width: 13px;
  height: 13px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.u435-check path {
  stroke-dasharray: 18;
  stroke-dashoffset: 18;
  animation: u435-draw 0.4s var(--ux-ease) 0.14s forwards;
}
@keyframes u435-draw {
  to {
    stroke-dashoffset: 0;
  }
}
.u435-pb {
  position: absolute;
  left: 14px;
  right: 14px;
  bottom: 0;
  height: 2px;
  border-radius: 2px;
  overflow: hidden;
}
.u435-pb i {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: currentColor;
  opacity: 0.48;
  transform-origin: 0 50%;
  animation: u435-pb linear forwards;
}
.u435-toast.is-paused .u435-pb i {
  animation-play-state: paused;
}
@keyframes u435-pb {
  from {
    transform: scaleX(1);
  }
  to {
    transform: scaleX(0);
  }
}
@media (prefers-reduced-motion: reduce) {
  .u435-pb {
    display: none;
  }
  .u435-check path {
    stroke-dashoffset: 0;
  }
}
</style>
