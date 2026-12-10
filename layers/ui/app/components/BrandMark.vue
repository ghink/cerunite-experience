<script setup lang="ts">
const { t } = useLocale()
const { branding, name: brand } = useBranding()
const { resolved } = useTheme()
/** 选择实例品牌标志的对比度和尺寸 */
const props = defineProps<{ light?: boolean; compact?: boolean }>()
const logo = computed(() =>
  props.light || resolved.value === 'dark'
    ? branding.value.brand_logo_light_url || branding.value.brand_logo_url
    : branding.value.brand_logo_url,
)
const failed = ref(false)
watch(logo, () => {
  failed.value = false
})
</script>
<template>
  <NuxtLink to="/" class="inline-flex items-center gap-3" :aria-label="t('ui.0_home', { 0: brand })"
    ><img
      v-if="logo && !failed"
      :src="logo"
      alt=""
      class="h-[42px] w-[42px] object-contain"
      referrerpolicy="no-referrer"
      @error="failed = true"
    /><span v-else class="brand-mark" :class="{ light }"
      ><span v-if="brand !== 'Cerunite 壹枢'" class="text-xl font-semibold" aria-hidden="true">{{
        Array.from(brand)[0]
      }}</span
      ><svg v-else width="30" height="30" viewBox="0 0 32 32" fill="none" aria-hidden="true">
        <path
          d="M22 7H12a5 5 0 0 0-5 5v8a5 5 0 0 0 5 5h10M22 13H14a3 3 0 0 0 0 6h8"
          stroke="currentColor"
          stroke-width="3.2"
          stroke-linecap="round"
        />
        <circle cx="24" cy="16" r="3" fill="currentColor" /></svg></span
    ><span
      v-if="!compact"
      class="text-xl font-semibold tracking-tight"
      :class="light ? 'text-white' : ''"
      >{{ brand }}</span
    ></NuxtLink
  >
</template>
<style scoped>
.brand-mark {
  display: grid;
  place-items: center;
  width: 42px;
  height: 42px;
  background: var(--color-primary);
  color: var(--color-primary-content);
  border-radius: 13px;
}
.brand-mark.light {
  background: #ffffff17;
  border: 1px solid #ffffff24;
}
</style>
