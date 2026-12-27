<!-- Lucian UX/UI Prompt #063 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#063 -->
<script setup lang="ts">
const { t } = useLocale()
/** 接收待评估的密码文本及最小长度要求 */
const props = withDefaults(defineProps<{ password: string; minLength?: number }>(), {
  minLength: 8,
})

const score = computed(() => {
  const value = props.password
  if (!value) return 0
  let points = 0
  if (Array.from(value).length >= props.minLength) points++
  if (/[0-9]/.test(value)) points++
  if (/[^A-Za-z0-9]/.test(value)) points++
  if (Array.from(value).length >= Math.max(12, props.minLength + 4)) points++
  return Math.max(1, points)
})

const palette = ['var(--ux-danger)', 'var(--ux-warn)', 'var(--color-info)', 'var(--ux-mint)']
const activeColor = computed(() => (score.value > 0 ? palette[score.value - 1] : ''))
const label = computed(() => {
  if (score.value === 1) return t('ui.password_strength_weak')
  if (score.value === 2) return t('ui.password_strength_fair')
  if (score.value === 3) return t('ui.password_strength_good')
  if (score.value >= 4) return t('ui.password_strength_strong')
  return ''
})
</script>
<template>
  <div class="ux u063-wrap">
    <div class="u063-meter" aria-hidden="true">
      <i
        v-for="segment in 4"
        :key="segment"
        :style="segment <= score ? { background: activeColor } : undefined"
      />
    </div>
    <p v-if="label" role="status" class="mt-1 text-xs font-medium text-muted">{{ label }}</p>
  </div>
</template>
<style scoped>
.u063-meter {
  display: flex;
  gap: 5px;
  margin-top: 4px;
}
.u063-meter i {
  flex: 1;
  height: 4px;
  border-radius: 2px;
  background: var(--color-base-300);
  transition: background-color 0.25s var(--ux-ease);
}
@media (prefers-reduced-motion: reduce) {
  .u063-meter i {
    transition: none;
  }
}
</style>
