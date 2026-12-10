<script setup lang="ts">
const { tagline } = useBranding()
const { t } = useLocale()
</script>
<template>
  <div class="auth-layout">
    <header class="absolute right-5 top-5 z-50 flex items-center gap-2 sm:right-8 sm:top-6">
      <ThemeSelect />
      <LanguageSelect />
    </header>
    <main class="flex w-full flex-1 items-center justify-center py-10 sm:py-12">
      <section class="w-full max-w-[400px]">
        <div class="mb-9 flex flex-col items-center gap-3 text-center">
          <BrandMark />
          <p v-if="tagline" class="muted max-w-full break-words text-sm leading-relaxed">
            {{ tagline }}
          </p>
        </div>
        <slot />
      </section>
    </main>
    <footer class="py-3 text-center text-xs text-muted">{{ t('ui.powered_by_cerunite') }}</footer>
  </div>
</template>
<style scoped>
.auth-layout {
  display: flex;
  min-height: 100vh;
  min-height: 100dvh;
  flex-direction: column;
  align-items: center;
  padding: 64px 24px 20px;
  background: var(--color-base-100);
}
</style>
