<!-- Lucian UX/UI Prompt #440 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#440 -->
<script setup lang="ts">
/** 接收空状态标题和辅助说明 */
defineProps<{ title?: string; description: string }>()
</script>
<template>
  <div class="ux u440">
    <div class="u440-ill" aria-hidden="true">
      <svg class="u440-il" viewBox="0 0 160 120">
        <ellipse class="sh" cx="80" cy="116" rx="50" ry="5" />
        <path class="sp" d="M138 22l1.8 4.4 4.4 1.8-4.4 1.8-1.8 4.4-1.8-4.4-4.4-1.8 4.4-1.8z" />
        <path class="sp" d="M20 40l1.4 3.4 3.4 1.4-3.4 1.4-1.4 3.4-1.4-3.4-3.4-1.4 3.4-1.4z" />
        <path class="sp" d="M128 70l1 2.5 2.5 1-2.5 1-1 2.5-1-2.5-2.5-1 2.5-1z" />
        <g class="fol">
          <path
            class="bk"
            d="M28 34a8 8 0 0 1 8-8h22a6 6 0 0 1 4.6 2.2l4.6 5.8H124a8 8 0 0 1 8 8v58a8 8 0 0 1-8 8H36a8 8 0 0 1-8-8z"
          />
          <path
            class="fr"
            d="M22 56a8 8 0 0 1 8-8h100a8 8 0 0 1 8 8.6l-4.4 44a8 8 0 0 1-8 7.4H34.4a8 8 0 0 1-8-7.4z"
          />
          <path class="fh" d="M30 48h100a8 8 0 0 1 8 8.6l-.3 3H22.1l-.1-3.6A8 8 0 0 1 30 48z" />
        </g>
      </svg>
    </div>
    <h3 v-if="title" class="mt-3 text-base font-semibold text-base-content">{{ title }}</h3>
    <p class="muted mt-2 max-w-md text-sm leading-relaxed">{{ description }}</p>
  </div>
</template>
<style scoped>
.u440 {
  position: relative;
  width: 100%;
  padding: 2.5rem 1.5rem;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
}
.u440-ill {
  position: relative;
}
.u440-il {
  width: 140px;
  height: 106px;
  overflow: visible;
  animation: u440-float 3.2s ease-in-out infinite;
}
@keyframes u440-float {
  50% {
    transform: translateY(-6px);
  }
}
.u440-il .sh {
  fill: var(--ux-ink);
  opacity: 0.08;
  transform-box: fill-box;
  transform-origin: center;
  animation: u440-sh 3.2s ease-in-out infinite;
}
@keyframes u440-sh {
  50% {
    transform: scaleX(0.86);
    opacity: 0.05;
  }
}
.u440-il .bk {
  fill: color-mix(in srgb, var(--ux-accent) 34%, var(--ux-surface));
}
.u440-il .fr {
  fill: var(--ux-accent);
}
.u440-il .fh {
  fill: #ffffff;
  opacity: 0.16;
}
.u440-il .sp {
  fill: var(--ux-warn);
  transform-box: fill-box;
  transform-origin: center;
  animation: u440-tw 2.4s ease-in-out infinite;
}
.u440-il .sp:nth-of-type(2) {
  animation-delay: -0.8s;
  fill: var(--ux-mint);
}
.u440-il .sp:nth-of-type(3) {
  animation-delay: -1.6s;
  fill: var(--ux-accent-2);
}
@keyframes u440-tw {
  0%,
  100% {
    transform: scale(0.6);
    opacity: 0.35;
  }
  50% {
    transform: scale(1);
    opacity: 1;
  }
}
@media (prefers-reduced-motion: reduce) {
  .u440-il,
  .u440-il .sh,
  .u440-il .sp {
    animation: none;
  }
}
</style>
