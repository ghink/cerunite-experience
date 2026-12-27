<script setup lang="ts">
const { t } = useLocale()
</script>
<template>
  <div class="auth-split">
    <div class="hidden lg:block">
      <AuthGridBeamPanel />
    </div>
    <div class="lg:hidden">
      <AuthGridBeamPanel compact />
    </div>
    <div class="auth-stage-shell">
      <header class="hidden items-center justify-end gap-2 px-8 py-5 lg:flex">
        <ThemeSelect />
        <LanguageSelect />
      </header>
      <main
        class="flex flex-1 items-center justify-center px-5 py-7 sm:px-10 lg:px-12 lg:pb-14 lg:pt-2"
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
}
</style>
