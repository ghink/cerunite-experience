<script setup lang="ts">
import type { ThemePreference } from '../composables/useTheme'

const { t } = useLocale()
const { preference, resolved, setPreference } = useTheme()
const selector = useSelectorFocus()
const { open } = selector
const optionsID = useId()
const options = useTranslated((): { value: ThemePreference; label: string; icon: string }[] => [
  { value: 'light', label: t('ui.light_mode'), icon: 'sun' },
  { value: 'dark', label: t('ui.dark_mode'), icon: 'moon' },
  { value: 'system', label: t('ui.system_preference'), icon: 'devices' },
])
/** 选择外观偏好并返回焦点到其选择器 */
function select(value: ThemePreference) {
  setPreference(value)
  selector.close()
}
</script>
<template>
  <div
    :ref="selector.root"
    class="relative"
    @keydown.esc="selector.escape"
    @keydown="selector.move"
  >
    <button
      :ref="selector.trigger"
      type="button"
      class="btn btn-ghost btn-square"
      :aria-label="t('ui.appearance')"
      :aria-expanded="open"
      :aria-controls="open ? optionsID : undefined"
      aria-haspopup="dialog"
      @click="selector.toggle"
    >
      <AppIcon :name="resolved === 'dark' ? 'moon' : 'sun'" :size="22" />
    </button>
    <Transition name="appearance-menu" @before-leave="(el) => el.setAttribute('inert', '')">
      <div
        v-if="open"
        :id="optionsID"
        role="dialog"
        class="absolute right-0 top-full z-50 mt-2 min-w-44 rounded-xl border border-base-300 bg-base-100 p-1.5 text-base-content shadow-lg"
        :aria-label="t('ui.appearance')"
      >
        <button
          v-for="option in options"
          :key="option.value"
          type="button"
          data-selector-option
          class="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm hover:bg-base-200 focus-visible:bg-base-200"
          :aria-pressed="preference === option.value"
          @click="select(option.value)"
        >
          <AppIcon :name="option.icon" :size="18" />
          <span>{{ option.label }}</span>
          <AppIcon v-if="preference === option.value" name="check" :size="16" class="ml-auto" />
        </button>
      </div>
    </Transition>
  </div>
</template>
<style scoped>
.appearance-menu-enter-active,
.appearance-menu-leave-active {
  transition:
    opacity 150ms var(--ease-out),
    transform 160ms var(--ease-out);
  transform-origin: top right;
}
.appearance-menu-leave-active {
  pointer-events: none;
}
.appearance-menu-enter-from,
.appearance-menu-leave-to {
  opacity: 0;
  transform: translateY(-5px) scale(0.97);
}
@media (prefers-reduced-motion: reduce) {
  .appearance-menu-enter-active,
  .appearance-menu-leave-active {
    transition: none;
  }
  .appearance-menu-enter-from,
  .appearance-menu-leave-to {
    transform: none;
  }
}
</style>
