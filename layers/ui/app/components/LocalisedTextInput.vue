<script setup lang="ts">
/** 接收字段的展示和验证限制 */
const props = defineProps<{
  field?: string
  label: string
  multiline?: boolean
  maxlength: number
  required?: boolean
}>()
/** 绑定默认内容语言中的文本 */
const base = defineModel<string>({ required: true })
/** 将彼此的内容语言中的创作文本进行绑定 */
const translations = defineModel<Record<string, string>>('translations', { required: true })
const editing = ref('default')
useConfigurationFieldGroup(
  () => props.field,
  (field) => {
    if (field === props.field) editing.value = 'default'
    else if (props.field && field.startsWith(props.field + '_i18n')) {
      const language = field.slice((props.field + '_i18n.').length)
      if (Object.hasOwn(translations.value, language)) editing.value = language
      else if (editing.value === 'default')
        editing.value = Object.keys(translations.value).sort()[0] || 'default'
    }
  },
)

// 按当前编辑的语言生成字段路径，使校验错误能定位到对应输入框
const validationField = computed(() =>
  props.field
    ? props.field + (editing.value === 'default' ? '' : '_i18n.' + editing.value)
    : undefined,
)
const locales = computed(() => ['default', ...Object.keys(translations.value).sort()])
const value = computed({
  /** 返回当前选定内容语言的文本 */
  get: () => (editing.value === 'default' ? base.value : translations.value[editing.value] || ''),
  /** 将编辑后的文本存储在当前选定的内容语言中 */
  set: (value: string) => {
    if (editing.value === 'default') base.value = value
    else translations.value = { ...translations.value, [editing.value]: value }
  },
})
/** 添加空翻译以供所选语言使用 */
function add(tag: string) {
  translations.value = { ...translations.value, [tag]: '' }
}
/** 移除翻译并返回默认语言 */
function remove(tag: string) {
  const next = { ...translations.value }
  delete next[tag]
  translations.value = next
  editing.value = 'default'
}
</script>
<template>
  <div class="space-y-3" :data-validation-group="field ? `${field} ${field}_i18n` : undefined">
    <ContentLanguageSelect
      v-model="editing"
      :locales="locales"
      removable
      @add="add"
      @remove="remove"
    />
    <label class="field"
      >{{ props.label }}
      <CodePointTextarea
        v-if="multiline"
        v-model="value"
        :data-validation-field="validationField"
        class="textarea"
        rows="3"
        :maximum="maxlength"
        :lang="editing === 'default' ? undefined : editing"
      />
      <input
        v-else
        v-model="value"
        :data-validation-field="validationField"
        class="input"
        :required="required && editing === 'default'"
        v-bind="codePointLimit(maxlength)"
        :lang="editing === 'default' ? undefined : editing"
      />
    </label>
  </div>
</template>
