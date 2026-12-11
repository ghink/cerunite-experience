<script setup lang="ts">
import type { MessagePriority, MessageRoutes } from '@cerunite/sdk/api'
/** 验证路由是否属于某个应用，以及它们的部分是否被显示 */
const props = withDefaults(defineProps<{ application?: boolean; active?: boolean }>(), {
  active: true,
})
/** 将分配给每个投递目的连接器绑定起来 */
const value = defineModel<MessageRoutes>({ required: true })
/** 实例可以在用途路由之外指定各渠道的默认发送顺序 */
const priority = defineModel<MessagePriority>('priority')
const { t } = useLocale()
const messages = useMessagePurposes()
const options = useConnectorChoices(
  { category: 'messaging', enabled: true },
  () => [
    ...Object.values(value.value.email),
    ...Object.values(value.value.sms),
    ...(priority.value?.email ?? []),
    ...(priority.value?.sms ?? []),
  ],
  () => props.active,
)
const { catalogue } = options
const prefix = computed(() => (props.application ? 'messaging.routes' : 'message_routes'))
const channels = computed(() => [
  { id: 'email' as const, label: t('ui.email_2') },
  { id: 'sms' as const, label: t('ui.sms') },
])

/** 读取可以分配的连接器 */
async function load() {
  await catalogue.start()
  await options.resolve()
}
onMounted(() =>
  watch(
    () => props.active,
    (active) => {
      if (active && !catalogue.loaded.value && !catalogue.loading.value) void load()
    },
    { immediate: true },
  ),
)

/** 列出可以在通道上分配的投递目的 */
function purposes(channel: 'email' | 'sms') {
  // 安全通知由实例统一配置，邀请路由也只出现在实例的邮件设置中
  const assignable = messages.value.filter(
    (purpose) => !props.application || purpose.id !== 'security',
  )
  const invitation = !props.application && channel === 'email'
  return [
    { id: 'default', label: t('ui.default_delivery_connector') },
    ...assignable,
    ...(invitation ? [{ id: 'invite', label: t('ui.invitation_emails') }] : []),
  ]
}

/** 为无连接器用途分配选择 */
function unassigned(purpose: string) {
  if (purpose !== 'default') return t('ui.use_default_settings')
  return props.application ? t('ui.use_system_settings') : t('ui.use_sender_priority')
}

/** 返回通道的可选择发送方 */
function choices(channel: string) {
  return catalogue.items.value.filter((item) => item.capability === channel && item.enabled)
}

/** 更新一个投递任务 */
function assign(channel: 'email' | 'sms', purpose: string, event: Event) {
  value.value = {
    ...value.value,
    [channel]: { ...value.value[channel], [purpose]: (event.target as HTMLSelectElement).value },
  }
}

/** 标识需要在显示页面之外保留的选项的赋值 */
function unavailable(channel: 'email' | 'sms', purpose: string) {
  const id = value.value[channel][purpose]
  return id && !choices(channel).some((item) => item.id === id)
}

/** 命名保留的赋值或报告其连接器无法使用 */
function assignedLabel(channel: 'email' | 'sms', purpose: string) {
  const id = value.value[channel][purpose] || ''
  const connector = options.find(id)
  if (connector?.enabled && connector.capability === channel) return connector.name
  if (!connector && !options.references.loaded.value) return id
  return t('ui.disabled_or_removed')
}
</script>
<template>
  <div class="space-y-5" :data-validation-group="prefix">
    <p class="muted text-sm">
      {{
        application
          ? t('ui.choose_delivery_channels_for_this_application_or_use_the_system')
          : t('ui.choose_a_delivery_channel_for_each_message_type')
      }}
    </p>
    <ReadState
      class="space-y-5"
      :loading="catalogue.loading.value"
      :loaded="catalogue.loaded.value"
      :error="catalogue.error.value"
      :empty="false"
      :loading-text="t('ui.loading_connectors')"
      @retry="catalogue.retry"
    >
      <div class="flex flex-wrap items-end gap-3">
        <label class="field grow">
          {{ t('ui.search_connectors') }}
          <DirectorySearchInput
            v-model="catalogue.draft.q"
            class="input"
            @keydown.enter.prevent.stop="catalogue.search"
          />
        </label>
        <button
          type="button"
          class="btn btn-outline"
          :disabled="catalogue.loading.value"
          @click="catalogue.search"
        >
          {{ t('ui.search') }}
        </button>
      </div>
      <div v-for="channel in channels" :key="channel.id" class="space-y-4">
        <h3 class="font-semibold">{{ channel.label }}</h3>
        <ConnectorPriorityList
          v-if="priority && !application"
          :model-value="priority[channel.id]"
          :label="channel.label"
          :field="`message_priority.${channel.id}`"
          :choices="choices(channel.id)"
          :find="options.find"
          @update:model-value="priority = { ...priority, [channel.id]: $event }"
        />
        <div class="field-grid grid gap-4 sm:grid-cols-2">
          <label v-for="purpose in purposes(channel.id)" :key="purpose.id" class="field">
            {{ purpose.label }}
            <select
              class="select"
              :data-validation-field="`${prefix}.${channel.id}.${purpose.id}`"
              :value="value[channel.id]?.[purpose.id] || ''"
              @change="assign(channel.id, purpose.id, $event)"
            >
              <option value="">{{ unassigned(purpose.id) }}</option>
              <option
                v-if="unavailable(channel.id, purpose.id)"
                :value="value[channel.id]?.[purpose.id]"
              >
                {{ assignedLabel(channel.id, purpose.id) }}
              </option>
              <option v-for="item in choices(channel.id)" :key="item.id" :value="item.id">
                {{ item.name }}
              </option>
            </select>
          </label>
        </div>
      </div>
      <PageControls
        v-if="catalogue.hasPrevious.value || catalogue.hasNext.value"
        :page="catalogue.page.value"
        :total="catalogue.total.value"
        :previous="catalogue.hasPrevious.value"
        :next="catalogue.hasNext.value"
        :busy="catalogue.loading.value"
        @turn="catalogue.turn"
      />
    </ReadState>
  </div>
</template>
