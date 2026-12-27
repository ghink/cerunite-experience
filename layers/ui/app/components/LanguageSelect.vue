<script setup lang="ts">
import { interfaceLanguages, type Locale } from '../i18n/runtime'

const { locale, t, setLocale } = useLocale()
const selector = useSelectorFocus()
const { open } = selector
const optionsID = useId()
/** 选择界面语言并将焦点返回给其选择器 */
function select(value: Locale) {
  setLocale(value)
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
      :aria-label="t('ui.language')"
      :aria-expanded="open"
      :aria-controls="open ? optionsID : undefined"
      aria-haspopup="dialog"
      @click="selector.toggle"
    >
      <svg
        width="23"
        height="23"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="1.6"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <path
          d="M3 5h11M8.5 3v2M5 5c.6 4.6 3.1 7.8 7 10M12 5c-.6 4.6-3.2 8.2-8 11M13 21l4-11 4 11M14.5 17h5"
        />
      </svg>
    </button>
    <Transition name="language-menu" @before-leave="(el) => el.setAttribute('inert', '')">
      <div
        v-if="open"
        :id="optionsID"
        role="dialog"
        class="absolute right-0 top-full z-50 mt-2 min-w-40 rounded-xl border border-base-300 bg-base-100 p-1.5 text-base-content shadow-lg"
        :aria-label="t('ui.language')"
      >
        <button
          v-for="item in interfaceLanguages"
          :key="item.value"
          type="button"
          data-selector-option
          class="flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-left text-sm hover:bg-base-200 focus-visible:bg-base-200"
          :lang="item.value"
          :aria-current="locale === item.value ? 'true' : undefined"
          @click="select(item.value)"
        >
          <span>{{ item.label }}</span
          ><AppIcon v-if="locale === item.value" name="check" :size="16" />
        </button>
      </div>
    </Transition>
  </div>
</template>

<style scoped>
.language-menu-enter-active {
  transition:
    opacity 160ms ease,
    transform 180ms cubic-bezier(0.2, 0.8, 0.2, 1);
}
.language-menu-leave-active {
  transition:
    opacity 120ms ease,
    transform 140ms ease;
  pointer-events: none;
}
.language-menu-enter-from,
.language-menu-leave-to {
  opacity: 0;
  transform: translateY(-5px) scale(0.985);
}
.language-menu-enter-active,
.language-menu-leave-active {
  transform-origin: top right;
}
@media (prefers-reduced-motion: reduce) {
  .language-menu-enter-active,
  .language-menu-leave-active {
    transition: none;
  }
  .language-menu-enter-from,
  .language-menu-leave-to {
    transform: none;
  }
}
</style>
