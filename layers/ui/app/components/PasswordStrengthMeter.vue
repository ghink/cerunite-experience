<script setup lang="ts">
// cspell:ignore color
const { t } = useLocale()
/** 接收待评估的密码文本及最小长度要求 */
const props = withDefaults(defineProps<{ password: string; minLength?: number }>(), {
  minLength: 8,
})

const score = computed(() => {
  const value = props.password
  if (!value || passwordLengthIssue(value, props.minLength)) return 0

  // 同一段内容反复出现时，不能仅凭总长度给出强密码提示
  const chars = Array.from(value)
  if (new Set(chars).size < 4 || (value + value).indexOf(value, 1) < value.length) return 1
  const classes = [/\p{Ll}/u, /\p{Lu}/u, /\p{N}/u, /[^\p{L}\p{N}]/u]
  const variety = classes.filter((pattern) => pattern.test(value)).length
  const long = chars.length >= Math.max(12, props.minLength + 4)
  return Math.max(1, Math.min(3, variety) + Number(long))
})

const palette = ['var(--ux-danger)', 'var(--ux-warn)', 'var(--color-info)', 'var(--ux-mint)']
const activeColour = computed(() => (score.value > 0 ? palette[score.value - 1] : ''))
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
        :style="segment <= score ? { background: activeColour } : undefined"
      />
    </div>
    <p role="status" class="mt-1 min-h-4 text-xs font-medium text-muted">{{ label }}</p>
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
