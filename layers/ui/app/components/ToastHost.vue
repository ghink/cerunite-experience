<!-- Lucian UX/UI Prompt #435 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#435 -->
<script setup lang="ts">
const { t } = useLocale()
const { items, dismiss, pause, resume } = useToasts()
const target = shallowRef<HTMLElement | string>('body')
const pauseReasons = reactive<Record<number, { pointer: boolean; focus: boolean }>>({})
const dragOffsets = reactive<Record<number, number>>({})
const draggingIds = reactive(new Set<number>())
const dragStart = new Map<number, { pointerId: number; x: number; t: number }>()
let observer: MutationObserver | undefined

/** 清理已销毁通知对应的暂停和拖拽状态，避免长时间停留后状态泄漏 */
function cleanupStale(activeIds: Set<number>) {
  for (const key of Object.keys(pauseReasons)) {
    const id = Number(key)
    if (!activeIds.has(id)) Reflect.deleteProperty(pauseReasons, id)
  }
  for (const key of Object.keys(dragOffsets)) {
    const id = Number(key)
    if (!activeIds.has(id)) Reflect.deleteProperty(dragOffsets, id)
  }
  for (const id of draggingIds) {
    if (!activeIds.has(id)) draggingIds.delete(id)
  }
  for (const id of dragStart.keys()) {
    if (!activeIds.has(id)) dragStart.delete(id)
  }
}

watch(
  () => items.value.map((item) => item.id),
  (ids) => {
    cleanupStale(new Set(ids))
  },
)

/** 在窗口失焦或手势中断时复位所有进行中的拖拽并恢复倒计时 */
function clearAllDrags() {
  for (const id of dragStart.keys()) {
    dragOffsets[id] = 0
    draggingIds.delete(id)
    release(id, 'pointer')
  }
  dragStart.clear()
}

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
  window.addEventListener('blur', clearAllDrags)
})

onBeforeUnmount(() => {
  observer?.disconnect()
  window.removeEventListener('blur', clearAllDrags)
  clearAllDrags()
})

/** 判断该通知当前是否处于指针悬停或键盘聚焦暂停状态 */
function isPaused(id: number) {
  const entry = pauseReasons[id]
  return Boolean(entry?.pointer) || Boolean(entry?.focus)
}

/** 暂停通知倒计时并独立记录悬停/聚焦原因 */
function hold(id: number, reason: 'pointer' | 'focus') {
  const entry = (pauseReasons[id] ??= { pointer: false, focus: false })
  entry[reason] = true
  pause(id, reason)
}

/** 恢复通知倒计时 */
function release(id: number, reason: 'pointer' | 'focus') {
  const entry = pauseReasons[id]
  if (entry) {
    entry[reason] = false
    if (!entry.pointer && !entry.focus) Reflect.deleteProperty(pauseReasons, id)
  }
  resume(id, reason)
}

/** 当焦点离开时，继续中断 */
function blur(event: FocusEvent, id: number) {
  if (!(event.currentTarget as HTMLElement).contains(event.relatedTarget as Node | null))
    release(id, 'focus')
}

/** 支持单指轻扫手势关闭通知，忽略第二根手指和按钮点击 */
function onPointerDown(event: PointerEvent, id: number) {
  if (event.button !== 0 || dragStart.has(id)) return
  if ((event.target as HTMLElement | null)?.closest('button')) return
  dragStart.set(id, { pointerId: event.pointerId, x: event.clientX, t: event.timeStamp })
  draggingIds.add(id)
  dragOffsets[id] = 0
  hold(id, 'pointer')
  try {
    ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
  } catch {
    // 某些环境不支持指针捕获
  }
}

/** 更新滑动偏移 */
function onPointerMove(event: PointerEvent, id: number) {
  const start = dragStart.get(id)
  if (start?.pointerId !== event.pointerId) return
  dragOffsets[id] = event.clientX - start.x
}

/** 在手势被浏览器取消或丢失捕获时平滑复位而不误关通知 */
function cancelDrag(event: PointerEvent, id: number) {
  const start = dragStart.get(id)
  if (start?.pointerId !== event.pointerId) return
  dragStart.delete(id)
  draggingIds.delete(id)
  dragOffsets[id] = 0
  release(id, 'pointer')
}

/** 释放滑动，需达到位移阈值或带有足够位移的快速轻扫才关闭通知 */
function onPointerUp(event: PointerEvent, id: number) {
  const start = dragStart.get(id)
  if (start?.pointerId !== event.pointerId) return
  dragStart.delete(id)
  draggingIds.delete(id)
  const dx = event.clientX - start.x
  const dt = Math.max(1, event.timeStamp - start.t)
  const velocity = Math.abs(dx) / dt
  if (Math.abs(dx) >= 84 || (Math.abs(dx) >= 24 && velocity > 0.55)) {
    dragOffsets[id] = dx > 0 ? Math.max(dx, 140) : Math.min(dx, -140)
    dismiss(id)
    return
  }
  dragOffsets[id] = 0
  release(id, 'pointer')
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
          :class="[
            `feedback-toast-${item.kind}`,
            { 'is-paused': isPaused(item.id), 'is-dragging': draggingIds.has(item.id) },
          ]"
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
          @pointercancel="cancelDrag($event, item.id)"
          @lostpointercapture="cancelDrag($event, item.id)"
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
            class="feedback-toast-close min-h-11 min-w-11 sm:min-h-8 sm:min-w-8"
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
.u435-toast.is-dragging {
  user-select: none;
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
    animation: none;
    stroke-dashoffset: 0;
  }
}
</style>
