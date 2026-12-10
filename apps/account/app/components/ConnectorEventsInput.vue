<script setup lang="ts">
import { eventGroups } from '~/utils/connectorCatalogue'
/** 绑定订阅的事件名称 */
const selected = defineModel<string[]>({ required: true })
/** 接收标签、包含通用条目的事件目录以及编辑是否不可用的信息 */
const props = defineProps<{ label: string; options: string[]; disabled?: boolean }>()
const { t } = useLocale()
const everything = '*'
const names = computed(() => props.options.filter((name) => name !== everything))
const groups = computed(() => eventGroups(names.value))
const all = computed(() => selected.value.includes(everything))
const unsupported = computed(() =>
  selected.value.filter((name) => name !== everything && !names.value.includes(name)),
)

/** 订阅所有事件，或返回空显式选择 */
function subscribeAll(event: Event) {
  selected.value = (event.target as HTMLInputElement).checked ? [everything] : []
}

/** 在显式选择中添加一个或删除一个事件 */
function toggle(name: string, event: Event) {
  const chosen = selected.value.filter((entry) => entry !== name)
  selected.value = (event.target as HTMLInputElement).checked ? [...chosen, name] : chosen
}

/** 删除不再包含在目录中的存储条目 */
function drop(name: string) {
  selected.value = selected.value.filter((entry) => entry !== name)
}

/** 统计一个组中的选定事件数量 */
function chosen(events: string[]) {
  return events.filter((name) => selected.value.includes(name)).length
}
</script>
<template>
  <fieldset class="space-y-3" :disabled="disabled">
    <legend class="text-sm font-medium">{{ label }}</legend>
    <label class="flex items-center gap-2 text-sm"
      ><input
        type="checkbox"
        class="checkbox checkbox-sm"
        :checked="all"
        @change="subscribeAll"
      />{{ t('ui.subscribe_to_every_event_including_events_added_later') }}</label
    >
    <ul
      v-if="unsupported.length"
      class="space-y-2"
      :aria-label="t('ui.events_that_are_no_longer_supported')"
    >
      <li
        v-for="name in unsupported"
        :key="name"
        class="flex flex-wrap items-center gap-3 rounded-lg bg-warning-soft p-3 text-xs text-warning"
      >
        <span>{{ t('ui.the_event_0_is_not_in_the_event_catalogue_and', { 0: name }) }}</span>
        <button type="button" class="btn btn-xs" @click="drop(name)">{{ t('ui.remove') }}</button>
      </li>
    </ul>
    <template v-if="!all">
      <details v-for="entry in groups" :key="entry.group" class="rounded-lg border border-base-300">
        <summary class="cursor-pointer px-4 py-3 text-sm">
          <span class="mono">{{ entry.group }}</span>
          <span class="muted ml-2 text-xs">{{
            t('ui.0_of_1_selected', { 0: chosen(entry.events), 1: entry.events.length })
          }}</span>
        </summary>
        <div class="grid gap-2 px-4 pb-4 sm:grid-cols-2">
          <label v-for="name in entry.events" :key="name" class="flex items-center gap-2 text-xs"
            ><input
              type="checkbox"
              class="checkbox checkbox-xs"
              :checked="selected.includes(name)"
              @change="toggle(name, $event)"
            /><span class="mono break-all">{{ name }}</span></label
          >
        </div>
      </details>
      <p v-if="!selected.length" class="text-xs text-error" role="status">
        {{ t('ui.select_at_least_one_event') }}
      </p>
    </template>
  </fieldset>
</template>
