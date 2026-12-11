<script setup lang="ts">
import type { ConnectorField, JSONValue } from '@cerunite/sdk/api'
/** 保留字段的原始 JSON 类型，避免 Vue 把空字符串按布尔属性转换成 true */
const value = defineModel<JSONValue | undefined>({ type: null })
/** 接收编辑设置，以及编辑是否不可用 */
defineProps<{ field: ConnectorField; disabled?: boolean }>()
const text = useConnectorText()
</script>
<template>
  <ConnectorEventsInput
    v-if="field.type === 'events'"
    v-model="value as string[]"
    :label="text.fieldName(field)"
    :options="field.options || []"
    :disabled="disabled"
  />
  <label v-else-if="field.type === 'boolean'" class="flex items-center gap-2 text-sm"
    ><input v-model="value" type="checkbox" :disabled="disabled" />{{
      text.fieldName(field)
    }}</label
  >
  <label v-else class="field"
    >{{ text.fieldName(field)
    }}<select
      v-if="field.type === 'select'"
      v-model="value"
      class="select"
      :required="field.required"
      :disabled="disabled"
    >
      <option v-for="option in field.options" :key="option" :value="option">
        {{ text.optionName(option) }}
      </option></select
    ><textarea
      v-else-if="field.type === 'multiline'"
      v-model="value as string"
      class="textarea mono"
      rows="5"
      :required="field.required"
      :disabled="disabled" /><input
      v-else-if="field.type === 'number'"
      v-model.number="value"
      class="input"
      type="number"
      :required="field.required"
      :min="field.minimum"
      :max="field.maximum"
      :disabled="disabled" /><input
      v-else
      v-model.trim="value as string"
      class="input"
      :required="field.required"
      :disabled="disabled"
  /></label>
</template>
