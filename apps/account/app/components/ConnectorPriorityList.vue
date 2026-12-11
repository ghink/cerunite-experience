<script setup lang="ts">
import type { Connector } from '@cerunite/sdk/api'
/** 接收当前渠道、可添加的连接器及已保存连接器的查找方式 */
const props = defineProps<{
  label: string
  field: string
  choices: Connector[]
  find: (id: string) => Connector | undefined
}>()
/** 绑定当前渠道的发送方顺序 */
const order = defineModel<string[]>({ required: true })
const { t } = useLocale()
const available = computed(() => props.choices.filter((item) => !order.value.includes(item.id)))

/** 把选中的发送方追加到末尾，并将选择框恢复到提示项 */
function add(event: Event) {
  const select = event.target as HTMLSelectElement
  if (available.value.some((item) => item.id === select.value))
    order.value = [...order.value, select.value]
  select.value = ''
}

/** 交换相邻发送方的位置，保留其他发送方的相对顺序 */
function move(index: number, direction: number) {
  const target = index + direction
  if (target < 0 || target >= order.value.length) return
  const next = [...order.value]
  const [id] = next.splice(index, 1)
  if (!id) return
  next.splice(target, 0, id)
  order.value = next
}
</script>
<template>
  <fieldset class="space-y-2 rounded-xl border border-base-300 p-4" :data-validation-group="field">
    <legend class="px-1 text-sm font-semibold">
      {{ t('ui.channel_sender_priority', { 0: label }) }}
    </legend>
    <p class="muted text-xs">{{ t('ui.sender_priority_help') }}</p>
    <ol v-if="order.length" class="space-y-1">
      <li v-for="(id, index) in order" :key="id" class="flex flex-wrap items-center gap-2">
        <span class="min-w-0 grow break-all text-sm"
          >{{ index + 1 }}. {{ find(id)?.name || id }}
          <small v-if="find(id)?.enabled === false" class="muted">{{
            t('ui.disabled_or_removed')
          }}</small></span
        >
        <button
          type="button"
          class="btn btn-ghost btn-sm"
          :aria-label="t('ui.raise_sender', { 0: find(id)?.name || id })"
          :disabled="index === 0"
          @click="move(index, -1)"
        >
          ↑
        </button>
        <button
          type="button"
          class="btn btn-ghost btn-sm"
          :aria-label="t('ui.lower_sender', { 0: find(id)?.name || id })"
          :disabled="index === order.length - 1"
          @click="move(index, 1)"
        >
          ↓
        </button>
        <button
          type="button"
          class="btn btn-ghost btn-sm"
          :aria-label="t('ui.remove_sender', { 0: find(id)?.name || id })"
          @click="order = order.filter((item) => item !== id)"
        >
          {{ t('ui.remove') }}
        </button>
      </li>
    </ol>
    <select
      class="select w-full"
      :data-validation-field="field"
      :aria-label="t('ui.channel_sender_priority', { 0: label })"
      value=""
      @change="add"
    >
      <option value="">{{ t('ui.append_sender') }}</option>
      <option v-for="item in available" :key="item.id" :value="item.id">{{ item.name }}</option>
    </select>
  </fieldset>
</template>
