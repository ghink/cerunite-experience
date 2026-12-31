<script setup lang="ts">
const { t } = useLocale()
</script>
<template>
  <div class="auth-split relative">
    <a
      href="#main-content"
      :class="[
        'sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50',
        'focus:rounded-lg focus:bg-base-100 focus:px-4 focus:py-2 focus:text-sm focus:text-base-content focus:shadow-lg',
      ]"
    >
      {{ t('ui.skip_to_main_content') }}
    </a>
    <AuthGridBeamPanel />
    <div class="auth-utility-bar">
      <ThemeSelect />
      <LanguageSelect />
    </div>
    <div class="auth-stage-shell">
      <main
        id="main-content"
        class="flex flex-1 items-center justify-center px-5 py-7 sm:px-10 lg:px-12 lg:py-16"
      >
        <section class="w-full max-w-[408px]">
          <slot />
        </section>
      </main>
      <footer class="px-5 py-4 text-center text-xs text-muted lg:hidden">
        {{ t('ui.powered_by_cerunite') }}
      </footer>
    </div>
  </div>
</template>
<style scoped>
.auth-split {
  min-height: 100vh;
  min-height: 100dvh;
  display: flex;
  flex-direction: column;
  background: var(--color-base-100);
  overflow-x: clip;
}
.auth-utility-bar {
  position: absolute;
  top: 15px;
  right: 16px;
  z-index: 30;
  display: flex;
  align-items: center;
  gap: 4px;
  color: rgba(226, 247, 247, 0.92);
}
.auth-utility-bar :deep(.btn-ghost) {
  color: inherit;
}
.auth-utility-bar :deep(.btn-ghost:focus-visible) {
  outline-color: #80d4c8;
}
.auth-utility-bar :deep(.btn-ghost:hover) {
  background: rgba(255, 255, 255, 0.12);
  color: #ffffff;
}
.auth-stage-shell {
  display: flex;
  flex: 1;
  min-width: 0;
  flex-direction: column;
  background: var(--color-base-100);
}
@media (min-width: 1024px) {
  .auth-split {
    display: grid;
    grid-template-columns: 44% 56%;
  }
  .auth-utility-bar {
    top: 20px;
    right: 32px;
    color: var(--color-base-content);
  }
  .auth-utility-bar :deep(.btn-ghost:focus-visible) {
    outline-color: var(--color-primary);
  }
  .auth-utility-bar :deep(.btn-ghost:hover) {
    background: var(--color-base-200);
    color: var(--color-base-content);
  }
}
</style>
