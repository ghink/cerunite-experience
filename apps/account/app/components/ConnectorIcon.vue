<script setup lang="ts">
import { connectorAppearance } from '~/utils/connectorCatalogue'
/** 接收要绘制的连接器类型及其图标的尺寸 */
const props = withDefaults(defineProps<{ kind: string; size?: number }>(), { size: 25 })
const appearance = computed(() => connectorAppearance(props.kind))
</script>
<template>
  <span class="connector-icon" :data-tone="appearance.logo ? 'brand' : appearance.tone"
    ><img
      v-if="appearance.logo"
      :src="appearance.logo"
      alt=""
      class="provider-logo"
      width="32"
      height="32" /><AppIcon v-else :name="appearance.icon" :size="size"
  /></span>
</template>

<style scoped>
.connector-icon {
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  width: 3rem;
  height: 3rem;
  border-radius: 0.85rem;
  background: var(--color-base-200);
  color: var(--ui-muted);
}
.provider-logo {
  width: 2rem;
  height: 2rem;
  object-fit: contain;
}
/* 官方标志可能包含黑色或白色图案，因此应放置在一个中立的板块上 */
.connector-icon[data-tone='brand'] {
  background: #f0f3f5;
}
.connector-icon[data-tone='blue'] {
  background: var(--ui-info-soft);
  color: var(--color-info);
}
.connector-icon[data-tone='green'] {
  background: var(--ui-success-soft);
  color: var(--color-success);
}
.connector-icon[data-tone='violet'] {
  background: var(--ui-violet-soft);
  color: var(--ui-violet);
}
.connector-icon[data-tone='orange'] {
  background: var(--ui-warning-soft);
  color: var(--color-warning);
}
</style>
