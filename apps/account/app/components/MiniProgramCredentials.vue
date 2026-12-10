<script setup lang="ts">
import type { DirectMiniProgramInput } from '@cerunite/sdk/api'
/** 绑定由表单编辑的平台凭据 */
const credentials = defineModel<DirectMiniProgramInput>({ required: true })
/** 接收平台以及其字段是否可编辑 */
defineProps<{
  validationPrefix?: string
  updating?: boolean
  locked?: boolean
  disabled?: boolean
}>()
const { t } = useLocale()
</script>
<template>
  <div class="space-y-4" :data-validation-group="validationPrefix">
    <label class="field">
      <span>AppID</span>
      <input
        v-model.trim="credentials.app_id"
        :data-validation-field="validationPrefix ? `${validationPrefix}.app_id` : undefined"
        class="input"
        :disabled="locked || disabled"
        required
        autocomplete="off"
      />
    </label>
    <p class="muted text-sm">
      {{
        updating
          ? t('ui.leave_blank_to_keep_existing_credentials_saving_invalidates_existing_logins')
          : t('ui.credentials_are_stored_on_the_server_only')
      }}
    </p>
    <label v-if="credentials.platform === 'wechat'" class="field">
      <span>AppSecret</span>
      <input
        v-model="credentials.app_secret"
        :data-validation-field="validationPrefix ? `${validationPrefix}.app_secret` : undefined"
        class="input"
        type="password"
        autocomplete="new-password"
        :required="!updating"
        :disabled="disabled"
      />
    </label>
    <template v-else>
      <label class="field">
        <span>{{ t('ui.application_private_key') }}</span>
        <textarea
          v-model="credentials.private_key"
          :data-validation-field="validationPrefix ? `${validationPrefix}.private_key` : undefined"
          class="textarea min-h-32"
          autocomplete="off"
          :required="!updating"
          :disabled="disabled"
        />
      </label>
      <label class="field">
        <span>{{ t('ui.alipay_public_key') }}</span>
        <textarea
          v-model="credentials.public_key"
          :data-validation-field="validationPrefix ? `${validationPrefix}.public_key` : undefined"
          class="textarea min-h-32"
          autocomplete="off"
          :required="!updating"
          :disabled="disabled"
        />
      </label>
    </template>
  </div>
</template>
