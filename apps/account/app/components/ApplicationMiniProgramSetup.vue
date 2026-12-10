<script setup lang="ts">
import type { DirectMiniProgramInput } from '@cerunite/sdk/api'
const { t } = useLocale()
/** 绑定小程序连接的方式 */
const method = defineModel<'direct' | 'delegated'>('method', { required: true })
/** 绑定为直接连接的小程序输入的凭据 */
const credentials = defineModel<DirectMiniProgramInput>('credentials', { required: true })
/** 检查是否有保存操作正在执行 */
defineProps<{ busy: boolean }>()
</script>
<template>
  <section class="panel space-y-5 p-6">
    <h2 class="section-title">{{ t('ui.mini_program_login') }}</h2>
    <label class="field">
      <span>{{ t('ui.connection_method') }}</span>
      <select v-model="method" class="select">
        <option value="direct">{{ t('ui.enter_application_credentials') }}</option>
        <option value="delegated">{{ t('ui.third_party_platform_authorisation') }}</option>
      </select>
    </label>
    <MiniProgramCredentials
      v-if="method === 'direct'"
      v-model="credentials"
      validation-prefix="mini_program"
      :disabled="busy"
    />
    <p v-else class="muted text-sm">
      {{ t('ui.create_the_application_then_complete_mini_program_authorisation') }}
    </p>
  </section>
</template>
