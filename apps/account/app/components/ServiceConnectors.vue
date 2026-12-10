<script setup lang="ts">
import type { Connector } from '@cerunite/sdk/api'
import { inConnectorCategory } from '~/utils/connectorCatalogue'
/** 检查是管理服务连接器还是委托的平台连接器 */
const props = withDefaults(defineProps<{ mode?: 'services' | 'platforms' }>(), { mode: 'services' })
const platforms = computed(() => props.mode === 'platforms')
const { t } = useLocale()
const sdk = useCeruniteAPI('admin')
const resources = useResourceReads()
const directory = useConnectorDirectory()
const publicConfiguration = usePublicConfig()
const resource = computed(() => (platforms.value ? 'platforms' : 'connectors'))
const { busy, error, success, run, mutate } = useConfirmedMutation()
const tab = useRouteTab(['providers', 'deliveries'] as const, 'providers')
const categoryIDs = ['all', 'messaging', 'security', 'storage', 'events'] as const
const category = useRouteTab(categoryIDs, 'all', 'category')
const catalogue = usePagedQuery({
  filters: { category: 'all', q: '' },
  preserveDraft: true,
  clampPage: true,
  /** 读取一个类别及其全部能力数量 */
  read: ({ category, q }, page, signal) =>
    directory.read(
      {
        page,
        category:
          !platforms.value && category !== 'all'
            ? categoryIDs.find((item) => item === category)
            : undefined,
        q: q.trim() || undefined,
      },
      platforms.value,
      signal,
    ),
})
const { draft: filters, result, items, page, total } = catalogue
const drivers = computed(() => result.value?.drivers ?? [])
const tested = ref('')
const picker = ref<{ open: (category?: string) => void } | null>(null)
const editor = ref<{ open: (item?: Connector, kind?: string) => void } | null>(null)
const sections = useTranslated((): { id: 'providers' | 'deliveries'; label: string }[] => [
  { id: 'providers', label: t('ui.services_and_storage') },
  { id: 'deliveries', label: t('ui.delivery_records') },
])
const groups = useTranslated((): { id: ConnectorCategory; label: string }[] => [
  { id: 'all', label: platforms.value ? t('ui.all_platforms') : t('ui.all_connectors') },
  { id: 'messaging', label: t('ui.email_sms') },
  { id: 'security', label: t('ui.security') },
  { id: 'storage', label: t('ui.avatar_storage') },
  { id: 'events', label: t('ui.event_integrations') },
])
const categories = computed(() => (platforms.value ? groups.slice(0, 1) : groups))
const counted = computed(() =>
  categories.value.map((entry) => ({
    ...entry,
    count: Object.entries(result.value?.capability_counts ?? {})
      .filter(([capability]) => inConnectorCategory(capability, entry.id))
      .reduce((sum, [, count]) => sum + count, 0),
  })),
)
const categoryApplied = computed(
  () => platforms.value || catalogue.filters.value.category === category.value,
)
const visibleItems = computed(() => (categoryApplied.value ? items.value : []))

/** 查找存储的连接器的驱动程序 */
function driverOf(item: Connector) {
  return drivers.value.find((driver) => driver.kind === item.kind)
}

/** 读取显示类别的第一页并提交搜索结果 */
function load() {
  filters.category = platforms.value ? 'all' : category.value
  return catalogue.search()
}
onMounted(load)
watch(category, load)

/** 标记提供方列表及所有受影响的公共配置以进行替换 */
function invalidate(key: 'platforms' | 'connectors') {
  resources.invalidate(key)
  if (key === 'connectors') publicConfiguration.invalidate()
}

/** 报告已保存的连接器并重新读取列表 */
async function saved() {
  invalidate(resource.value)
  success.value = t('ui.connector_saved')
  await catalogue.refresh()
}

/** 在确认后移除禁用的连接器 */
function remove(item: Connector) {
  const key = resource.value

  // 按当前目录选择删除接口，并提交列表项的修订号，以便识别确认期间发生的修改
  return mutate(
    {
      title: t('ui.delete_the_connector'),
      message: t('ui.permanently_delete_connector_0', { '0': item.name }),
      action: t('ui.delete_permanently'),
      danger: true,
    },
    async () => {
      await sdk.call(
        key === 'platforms' ? 'deleteAdminPlatformsById' : 'deleteAdminConnectorsById',
        {
          params: { id: item.id },
          body: { revision: item.revision },
        },
      )

      invalidate(key)
    },
    {
      /** 确保显示的资源仍然具有删除权限 */
      current: () => key === resource.value,
      message: t('ui.connector_deleted'),
      refresh: catalogue.refresh,
    },
  )
}

/** 通过连接器排队测试投递，并列出被测试事件连接器的投递结果 */
async function test(item: Connector) {
  await run(async () => {
    if (item.capability === 'email')
      await sdk.call('postAdminNotificationsTest', { body: { connector_id: item.id } })
    else if (item.capability === 'sms')
      await sdk.call('postAdminNotificationsSmsTest', { body: { connector_id: item.id } })
    else await sdk.call('postAdminConnectorsByIdTest', { params: { id: item.id } })
    if (item.capability !== 'webhook') return
    tested.value = item.id
    tab.value = 'deliveries'
  }, t('ui.test_queued_check_delivery_history_for_the_result'))
}

/** 让被测试的连接器的投递行为适用于其他连接器或每个投递场景 */
function showSection(section: 'providers' | 'deliveries') {
  tested.value = ''
  tab.value = section
}
</script>
<template>
  <div>
    <PageHeading
      :eyebrow="platforms ? 'PLATFORMS' : 'CONNECTORS'"
      :title="platforms ? t('ui.platform_integrations') : t('ui.connectors')"
      :description="
        platforms
          ? t('ui.manage_wechat_and_alipay_third_party_platform_credentials')
          : t('ui.manage_messaging_storage_and_verification_services')
      "
      ><button
        type="button"
        class="btn btn-primary"
        :disabled="!catalogue.loaded.value || busy"
        @click="picker?.open(category)"
      >
        {{ t('ui.add_connector') }}
      </button></PageHeading
    >

    <FormFeedback :error="error" :success="success" class="mb-5" />
    <AppTabs
      :model-value="tab"
      :tabs="sections"
      :label="t('ui.connector_sections')"
      :disabled="busy"
      :single-section="platforms"
      @update:model-value="showSection"
    >
      <section v-if="platforms || tab === 'providers'" class="space-y-4">
        <p class="muted text-sm">
          {{
            platforms
              ? t('ui.configure_a_third_party_platform_then_receive_customer_mini_program')
              : t('ui.choose_services_for_email_sms_sign_in_verification_and_avatars')
          }}
        </p>
        <AppTabs
          v-model="category"
          :tabs="counted"
          :label="t('ui.connector_categories')"
          :single-section="platforms"
        >
          <form class="mb-4 flex flex-wrap items-end gap-3" @submit.prevent="load">
            <label class="field grow">
              {{ t('ui.search_connectors') }}
              <DirectorySearchInput v-model="filters.q" class="input" />
            </label>
            <button
              type="submit"
              class="btn btn-outline"
              :disabled="busy || catalogue.loading.value"
            >
              {{ t('ui.search') }}
            </button>
          </form>
          <ReadState
            :class="{ panel: !catalogue.loaded.value || !visibleItems.length }"
            :loading="catalogue.loading.value"
            :loaded="catalogue.loaded.value && categoryApplied"
            :error="catalogue.error.value"
            :empty="!visibleItems.length"
            :loading-text="t('ui.loading_2')"
            @retry="catalogue.retry"
          >
            <template #empty>
              <div class="p-8 text-center">
                <h2 class="font-semibold">{{ t('ui.no_connectors_in_this_category_yet') }}</h2>
                <p class="muted mt-2 text-sm">
                  {{ t('ui.choose_a_provider_to_connect_the_service_you_need') }}
                </p>
                <button type="button" class="btn mt-5" @click="picker?.open(category)">
                  {{ t('ui.add_connector') }}
                </button>
              </div>
            </template>
            <div class="grid gap-4 xl:grid-cols-2">
              <ConnectorCard
                v-for="item in visibleItems"
                :key="item.id"
                :item="item"
                :driver="driverOf(item)"
                :busy="busy"
                @edit="editor?.open(item)"
                @test="test(item)"
                @remove="remove(item)"
              />
            </div>
          </ReadState>
          <PageControls
            v-if="categoryApplied && (catalogue.hasPrevious.value || catalogue.hasNext.value)"
            :page="page"
            :total="total"
            :previous="catalogue.hasPrevious.value"
            :next="catalogue.hasNext.value"
            :busy="busy || catalogue.loading.value"
            @turn="catalogue.turn"
          />
        </AppTabs>
      </section>
      <ConnectorDeliveries v-else :key="tested" :endpoint="tested" />
    </AppTabs>
    <ConnectorPickerDialogue
      ref="picker"
      :drivers="drivers"
      :categories="categories"
      @select="editor?.open(undefined, $event.kind)"
    />
    <ConnectorEditorDialogue
      ref="editor"
      :drivers="drivers"
      :platforms="platforms"
      @saved="saved"
      @reselect="picker?.open(category)"
    />
  </div>
</template>
