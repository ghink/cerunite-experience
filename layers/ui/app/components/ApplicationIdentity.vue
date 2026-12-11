<script setup lang="ts">
/** 接收用于识别应用的名称和公共标识 */
const props = defineProps<{
  dark?: boolean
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
const logo = computed(() =>
  props.dark ? props.branding?.dark_logo_url || props.branding?.logo_url : props.branding?.logo_url,
)
const failed = ref(false)
watch(
  () => logo.value,
  () => {
    failed.value = false
  },
)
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
