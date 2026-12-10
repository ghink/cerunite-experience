<script setup lang="ts">
import type { Connector, ConnectorDriver } from '@cerunite/sdk/api'
/** 接收一个存储的连接器、其驱动程序以及是否正在运行某个操作 */
defineProps<{ item: Connector; driver?: ConnectorDriver | undefined; busy: boolean }>()
/** 请求编辑、测试投递或移除连接器 */
const emit = defineEmits<{ edit: []; test: []; remove: [] }>()
const { t } = useLocale()
const text = useConnectorText()
</script>
<template>
  <article class="panel flex flex-wrap items-center justify-between gap-4 p-6">
    <div class="flex min-w-0 items-start gap-4">
      <ConnectorIcon :kind="item.kind" />
      <div class="min-w-0">
        <p class="eyebrow">{{ text.capabilityName(item.capability) }}</p>
        <h2 class="mt-2 font-semibold">{{ item.name }}</h2>
        <p class="muted mt-1 text-xs">
          {{ text.providerName(driver) }} · {{ item.enabled ? t('ui.enabled') : t('ui.disabled') }}
        </p>
        <p v-if="item.credentials_unavailable" class="mt-2 text-xs text-error" role="status">
          {{ t('ui.the_stored_credentials_cannot_be_read_edit_the_connector_and') }}
        </p>
        <p class="mono muted mt-2 text-xs">{{ item.id }}</p>
      </div>
    </div>
    <div class="flex flex-wrap gap-2">
      <button type="button" class="btn btn-sm" :disabled="busy" @click="emit('edit')">
        {{ t('ui.edit') }}</button
      ><button
        v-if="['email', 'sms', 'webhook'].includes(item.capability)"
        type="button"
        class="btn btn-sm"
        :disabled="busy || !item.enabled"
        @click="emit('test')"
      >
        {{ t('ui.test_delivery') }}</button
      ><button
        type="button"
        class="btn btn-sm text-error"
        :disabled="busy || item.enabled"
        @click="emit('remove')"
      >
        {{ t('ui.delete') }}
      </button>
    </div>
  </article>
</template>
