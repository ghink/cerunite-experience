<script setup lang="ts">
/** 接收 API 允许的最大数量的 Unicode 码点 */
const props = defineProps<{ maximum: number }>()
/** 绑定在原生多行控件中输入的文本 */
const value = defineModel<string>({ required: true })
const { t } = useLocale()
const vFieldValidity = applyInputValidity
const lengthError = computed(() =>
  value.value.length > props.maximum && Array.from(value.value).length > props.maximum
    ? t('ui.at_most_0_characters', { 0: props.maximum })
    : '',
)
</script>

<template>
  <textarea v-model="value" :maxlength="maximum * 2" v-field-validity="lengthError" />
</template>
