<script setup lang="ts">
const { resolved } = useTheme()
/** 接收用于识别应用的名称和公共标识 */
const props = defineProps<{
  background?: 'light' | 'dark'
  heading?: 'h1' | 'h3'
  name: string
  nameI18n?: Record<string, string> | null
  branding?: {
    display_name?: string
    display_name_i18n?: Record<string, string> | null
    logo_url?: string
    dark_logo_url?: string
    terms_url?: string
    privacy_url?: string
  }
}>()
// 授权和登录使用页面主题，后台的另一种背景预览可以指定亮色或暗色
const logo = computed(() => {
  const branding = props.branding
  if ((props.background ?? resolved.value) === 'dark' && branding?.dark_logo_url) {
    return branding.dark_logo_url
  }
  return branding?.logo_url
})
const failed = ref(false)
watch(logo, () => {
  failed.value = false
})
const { text } = useContentText()
const title = computed(
  () =>
    text(props.branding?.display_name, props.branding?.display_name_i18n) ||
    text(props.name, props.nameI18n),
)
</script>
<template>
  <component
    :is="heading || 'div'"
    class="flex min-w-0 items-center gap-3 font-semibold"
    :class="heading ? 'text-2xl leading-tight' : 'text-sm'"
  >
    <img
      v-if="logo && !failed"
      :src="logo"
      alt=""
      width="48"
      height="48"
      referrerpolicy="no-referrer"
      class="h-12 w-12 shrink-0 rounded-xl object-contain"
      @error="failed = true"
    />
    <span
      v-else
      class="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"
      ><AppIcon name="grid" :size="24"
    /></span>
    <span class="min-w-0 wrap-anywhere">{{ title }}</span>
  </component>
</template>
