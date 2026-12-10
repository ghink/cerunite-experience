<script setup lang="ts">
// cspell:ignore dialog color
import type { ConnectorDriver } from '@cerunite/sdk/api'
import { inConnectorCategory } from '~/utils/connectorCatalogue'
/** 接收可用的驱动程序和将它们分类的类别 */
const props = defineProps<{
  drivers: ConnectorDriver[]
  categories: { id: string; label: string }[]
}>()
/** 报告为新连接器选择的驱动程序 */
const emit = defineEmits<{ select: [driver: ConnectorDriver] }>()
const { t } = useLocale()
const text = useConnectorText()
const modal = ref<Pick<HTMLDialogElement, 'open' | 'showModal' | 'close'> | null>(null)
const category = ref('all')
const search = ref('')
const matches = computed(() => {
  const wanted = search.value.trim().toLocaleLowerCase()
  return props.drivers.filter((driver) => {
    const names = [
      text.providerName(driver),
      text.capabilityName(driver.capability),
      text.providerDescription(driver.kind),
    ]
    return (
      inConnectorCategory(driver.capability, category.value) &&
      names.join(' ').toLocaleLowerCase().includes(wanted)
    )
  })
})

/** 以空搜索条件打开指定类别的目录 */
function open(selected = 'all') {
  category.value = selected
  search.value = ''
  modal.value?.showModal()
}

/** 关闭目录并报告选定的驱动程序 */
function choose(driver: ConnectorDriver) {
  modal.value?.close()
  emit('select', driver)
}
/** 提供打开目录的方法 */
defineExpose({ open })
</script>
<template>
  <AppDialogue ref="modal" labelled-by="connector-picker-title">
    <div class="modal-box w-full max-w-6xl p-6 sm:p-8">
      <div class="flex items-start justify-between gap-4">
        <div>
          <h2 id="connector-picker-title" class="text-xl font-semibold">
            {{ t('ui.add_a_connector') }}
          </h2>
          <p class="muted mt-2 text-sm">
            {{ t('ui.choose_a_provider_by_purpose_then_configure_its_connection') }}
          </p>
        </div>
        <button
          type="button"
          class="btn btn-sm"
          :aria-label="t('ui.close')"
          @click="modal?.close()"
        >
          <AppIcon name="close" />
        </button>
      </div>
      <div class="my-6 flex flex-col gap-4">
        <label class="sr-only" for="connector-search">{{ t('ui.search_connectors') }}</label>
        <input
          id="connector-search"
          v-model="search"
          type="search"
          class="input w-full"
          :placeholder="t('ui.search_by_name_or_purpose')"
        />
        <ConnectorCategoryTabs
          v-if="categories.length > 1"
          v-model="category"
          :categories="categories"
          :label="t('ui.connector_categories')"
        />
      </div>
      <div v-if="matches.length" class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <button
          v-for="driver in matches"
          :key="driver.kind"
          type="button"
          class="provider-card"
          @click="choose(driver)"
        >
          <ConnectorIcon :kind="driver.kind" :size="27" />
          <span class="min-w-0">
            <span class="muted text-xs">{{ text.capabilityName(driver.capability) }}</span>
            <span class="mt-1 block font-semibold">{{ text.providerName(driver) }}</span>
            <span class="muted mt-2 block text-sm leading-relaxed">{{
              text.providerDescription(driver.kind)
            }}</span>
          </span>
        </button>
      </div>
      <p v-else class="muted py-12 text-center" role="status">
        {{ t('ui.no_matching_connectors_try_another_keyword_or_category') }}
      </p>
    </div>
  </AppDialogue>
</template>

<style scoped>
.provider-card {
  display: flex;
  align-items: flex-start;
  gap: 1rem;
  text-align: start;
  padding: 1.25rem;
  border: 1px solid var(--color-base-300);
  border-radius: 1rem;
  background: var(--color-base-100);
  transition:
    border-color 0.18s,
    box-shadow 0.18s,
    transform 0.18s;
}
.provider-card:hover {
  border-color: var(--color-primary);
  box-shadow: 0 6px 20px var(--ui-shadow);
  transform: translateY(-2px);
}
.provider-card:focus-visible {
  outline: 2px solid var(--color-primary);
  outline-offset: 3px;
}
@media (prefers-reduced-motion: reduce) {
  .provider-card {
    transition: none;
    transform: none;
  }
}
</style>
