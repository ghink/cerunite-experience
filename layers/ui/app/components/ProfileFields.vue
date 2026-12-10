<script setup lang="ts">
const { t } = useLocale()
/** 在表单请求时包含通知语言字段 */
const props = defineProps<{ includeLanguage?: boolean }>()
/** 绑定账号的可编辑 OpenID Connect 个人资料字段 */
const model = defineModel<Record<string, unknown>>({ required: true })
const expanded = ref<HTMLDetailsElement>()
const vFieldValidity = applyInputValidity
const fields = useTranslated(() => [
  { key: 'family_name', label: t('ui.family_name'), type: 'text' },
  { key: 'given_name', label: t('ui.given_name'), type: 'text' },
  { key: 'middle_name', label: t('ui.middle_name'), type: 'text' },
  { key: 'nickname', label: t('ui.preferred_name'), type: 'text' },
  { key: 'gender', label: t('ui.gender'), type: 'text' },
  { key: 'birthdate', label: t('ui.date_of_birth'), type: 'date' },
  { key: 'profile', label: t('ui.profile_page'), type: 'url' },
  { key: 'website', label: t('ui.website'), type: 'url' },
  { key: 'zoneinfo', label: t('ui.time_zone'), type: 'text' },
])
const addressFields = useTranslated(() => [
  { key: 'country', label: t('ui.country_or_region') },
  { key: 'region', label: t('ui.state_or_region') },
  { key: 'locality', label: t('ui.city') },
  { key: 'street_address', label: t('ui.street_address') },
  { key: 'postal_code', label: t('ui.postal_code') },
  { key: 'formatted', label: t('ui.full_address') },
])
/** 返回编辑后的地址值 */
function address(): Record<string, unknown> {
  const value = model.value.address
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}
/** 返回字段值 */
function value(key: string, nested = false): string {
  const result = (nested ? address() : model.value)[key]
  return typeof result === 'string' ? result : ''
}
/** 在编码值过长的个人资料字段旁边标注字节限制 */
function byteError(key: string, nested = false) {
  return exceedsByteLimit(value(key, nested), 1024) ? t('ui.profile_byte_limit') : ''
}

/** 更新一个个人资料字段，同时保留相邻的值 */
function update(key: string, event: Event, nested = false) {
  const text = (event.target as HTMLInputElement | HTMLSelectElement).value
  const next = { ...(nested ? address() : model.value) }
  if (text) next[key] = text
  else delete next[key]
  if (!nested) model.value = next
  else {
    const profile = { ...model.value }

    // 地址字段都已清空时移除整个地址对象，使保存结果能表达用户删除地址的操作
    if (Object.keys(next).length) profile.address = next
    else delete profile.address
    model.value = profile
  }
}

/** 在浏览器聚焦无法提交的字段之前，扩展个人资料部分 */
function revealInvalidField() {
  if (expanded.value) expanded.value.open = true
}
</script>
<template>
  <details
    ref="expanded"
    class="rounded-xl border border-base-300 p-4"
    @invalid.capture="revealInvalidField"
  >
    <summary class="cursor-pointer text-sm font-semibold">
      {{ t('ui.more_profile_details') }}
    </summary>
    <div class="field-grid mt-5 grid gap-5 sm:grid-cols-2">
      <label v-for="field in fields" :key="field.key" class="field">
        {{ field.label }}
        <input
          class="input"
          :type="field.type"
          :value="value(field.key)"
          v-field-validity="byteError(field.key)"
          @input="update(field.key, $event)"
        />
        <small v-if="byteError(field.key)">{{ byteError(field.key) }}</small>
      </label>
      <label v-if="props.includeLanguage" class="field">
        {{ t('ui.notification_language') }}
        <input
          class="input"
          :value="value('locale')"
          maxlength="64"
          autocapitalize="none"
          :placeholder="t('ui.e_g_ja_fr_pt_br')"
          @input="update('locale', $event)"
        />
        <small class="muted">{{ t('ui.leave_empty_to_use_the_site_default_language') }}</small>
      </label>
    </div>
    <h3 class="mt-6 text-sm font-semibold">{{ t('ui.postal_address') }}</h3>
    <div class="field-grid mt-4 grid gap-5 sm:grid-cols-2">
      <label v-for="field in addressFields" :key="field.key" class="field">
        {{ field.label }}
        <input
          class="input"
          :value="value(field.key, true)"
          v-field-validity="byteError(field.key, true)"
          @input="update(field.key, $event, true)"
        />
        <small v-if="byteError(field.key, true)">{{ byteError(field.key, true) }}</small>
      </label>
    </div>
  </details>
</template>
