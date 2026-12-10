<script setup lang="ts">
// cspell:ignore color
/** 描述了一个可选类别及其持有的记录数量 */
interface CategoryTab {
  id: string
  label: string
  count?: number
}
/** 绑定所选类别 */
const selected = defineModel<string>({ required: true })
/** 接收要提供的类别和标签列表的名称 */
const props = defineProps<{ categories: CategoryTab[]; label: string }>()

/** 使用箭头键、Home 键和 End 键移动选择和键盘焦点 */
function move(event: KeyboardEvent) {
  // 左右键可从首尾循环，Home 和 End 直接定位，选中项和键盘焦点要一起移动
  const index = props.categories.findIndex((category) => category.id === selected.value)
  const last = props.categories.length - 1
  const targets: Record<string, number> = {
    ArrowRight: index === last ? 0 : index + 1,
    ArrowLeft: index === 0 ? last : index - 1,
    Home: 0,
    End: last,
  }
  const next = targets[event.key]
  if (next === undefined) return

  event.preventDefault()
  const target = props.categories[next]
  if (!target) return
  selected.value = target.id
  const tabs = (event.currentTarget as HTMLElement).parentElement
  tabs?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus()
}
</script>
<template>
  <div class="category-tabs" role="tablist" :aria-label="label">
    <button
      v-for="category in categories"
      :key="category.id"
      type="button"
      class="category-tab"
      :class="{ selected: selected === category.id }"
      role="tab"
      :aria-selected="selected === category.id"
      :tabindex="selected === category.id ? 0 : -1"
      @keydown="move"
      @click="selected = category.id"
    >
      {{ category.label }}
      <span v-if="category.count !== undefined" class="category-count">{{ category.count }}</span>
    </button>
  </div>
</template>

<style scoped>
.category-tabs {
  display: flex;
  overflow-x: auto;
  align-items: flex-end;
  gap: 0.2rem;
  border-bottom: 1px solid var(--color-base-300);
  padding: 0.4rem 0.4rem 0;
  background: var(--color-base-200);
  border-radius: 0.8rem 0.8rem 0 0;
}
.category-tab {
  position: relative;
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  padding: 0.8rem 1.15rem;
  border: 1px solid transparent;
  border-bottom: 0;
  border-radius: 0.65rem 0.65rem 0 0;
  color: var(--ui-muted);
  font-size: 0.8125rem;
  transition:
    background 0.18s,
    color 0.18s;
}
.category-tab:hover {
  color: var(--color-primary);
  background: var(--ui-selection);
}
.category-tab.selected {
  background: var(--color-base-100);
  border-color: var(--color-base-300);
  color: var(--color-primary);
  font-weight: 600;
  box-shadow: 0 1px 0 var(--color-base-100);
}
.category-tab.selected::before {
  content: '';
  position: absolute;
  top: 0;
  left: 0.9rem;
  right: 0.9rem;
  height: 2px;
  border-radius: 2px;
  background: var(--color-primary);
}
.category-count {
  min-width: 1.25rem;
  border-radius: 0.3rem;
  background: var(--color-base-200);
  font-size: 0.75rem;
}
.category-tab:focus-visible {
  outline: 2px solid var(--color-primary);
  outline-offset: 3px;
}
@media (prefers-reduced-motion: reduce) {
  .category-tab {
    transition: none;
  }
}
</style>
