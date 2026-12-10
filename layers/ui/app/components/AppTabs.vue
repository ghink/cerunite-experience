<script setup lang="ts" generic="Tab extends string">
/** 名称一节及其可选的记录数量 */
interface TabOption {
  id: Tab
  label: string
  count?: number | undefined
}

/** 将活动标签页绑定到父页面 */
const selected = defineModel<Tab>({ required: true })
/** 接收排序后的部分以及标签页列表的可访问名称 */
const props = defineProps<{
  tabs: readonly TabOption[]
  label: string
  disabled?: boolean
  singleSection?: boolean
}>()
const identity = useId()
const panelID = `${identity}-panel`
const tabList = ref<HTMLElement>()

/** 返回一个可选部分的标题标识符 */
function tabID(tab: Tab) {
  return `${identity}-tab-${tab}`
}

/** 按阅读顺序选择下一个标签页并聚焦其按钮 */
function move(event: KeyboardEvent, index: number) {
  const last = props.tabs.length - 1
  const targets: Record<string, number> = {
    ArrowRight: index === last ? 0 : index + 1,
    ArrowLeft: index === 0 ? last : index - 1,
    Home: 0,
    End: last,
  }
  const next = targets[event.key]
  if (next === undefined || props.disabled) return
  event.preventDefault()
  const target = props.tabs[next]
  if (!target) return
  selected.value = target.id
  tabList.value?.querySelectorAll<HTMLElement>('[role="tab"]')[next]?.focus()
}
</script>

<template>
  <slot v-if="singleSection" />
  <div v-else>
    <div
      ref="tabList"
      role="tablist"
      :aria-label="label"
      class="mb-6 flex gap-4 overflow-x-auto border-b border-base-300"
    >
      <button
        v-for="(tab, index) in tabs"
        :id="tabID(tab.id)"
        :key="tab.id"
        role="tab"
        type="button"
        class="shrink-0 border-b-2 px-1 py-3 text-sm"
        :class="
          selected === tab.id
            ? 'border-primary font-semibold text-primary'
            : 'border-transparent text-base-content/60'
        "
        :aria-selected="selected === tab.id"
        :aria-controls="panelID"
        :tabindex="selected === tab.id ? 0 : -1"
        :disabled="disabled"
        @keydown="move($event, index)"
        @click="selected = tab.id"
      >
        {{ tab.label
        }}<span v-if="tab.count !== undefined" class="badge badge-ghost badge-sm ml-2">{{
          tab.count
        }}</span>
      </button>
    </div>
    <div :id="panelID" role="tabpanel" :aria-labelledby="tabID(selected)" tabindex="0">
      <slot />
    </div>
  </div>
</template>
