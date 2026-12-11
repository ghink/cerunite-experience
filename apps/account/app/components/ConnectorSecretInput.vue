<script setup lang="ts">
import type { ConnectorField } from '@cerunite/sdk/api'
/** 绑定输入的凭据 */
const secret = defineModel<string | undefined>({ default: '' })
/** 绑定请求以移除存储的凭据 */
const clear = defineModel<boolean | undefined>('clear', { default: false })
/** 接收凭据字段，判断该值是否已存储，是否需要再次输入，以及编辑功能是否不可用 */
const props = defineProps<{
  field: ConnectorField
  configured: boolean
  resubmit: boolean
  disabled?: boolean
}>()
const { t } = useLocale()
const text = useConnectorText()
const required = computed(
  () => (props.field.required && !props.configured) || (props.resubmit && !clear.value),
)
</script>
<template>
  <div class="space-y-2">
    <label class="field"
      >{{ text.fieldName(field)
      }}<textarea
        v-if="field.type === 'secret_multiline'"
        v-model="secret"
        class="textarea mono"
        rows="5"
        autocomplete="off"
        :disabled="disabled || clear"
        :required="required"
      /><input
        v-else
        v-model="secret"
        class="input"
        type="password"
        autocomplete="new-password"
        :disabled="disabled || clear"
        :required="required"
      /><small v-if="field.key === 'authentication_header'">{{
        t('ui.authentication_header_hint')
      }}</small>
      <small v-if="resubmit">{{
        t('ui.the_destination_has_changed_enter_this_credential_again')
      }}</small
      ><small v-else-if="configured">{{
        t('ui.configured_leave_blank_to_keep_the_current_credential')
      }}</small></label
    ><label v-if="!field.required && configured" class="flex items-center gap-2 text-xs"
      ><input v-model="clear" type="checkbox" :disabled="disabled" />{{
        t('ui.clear_this_credential')
      }}</label
    >
  </div>
</template>
