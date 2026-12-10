<script setup lang="ts">
import type { ApplicationSummary } from '@cerunite/sdk/api'

/** 命名静态应用类别或动态注册视图 */
type ApplicationCategory = ApplicationSummary['application_type'] | 'all' | 'dynamic'
const { t } = useLocale()
const { text: contentText } = useContentText()
definePageMeta({ middleware: 'admin' })
useHead(() => ({ title: t('ui.applications') }))
const route = useRoute()
const directory = useApplicationDirectory()
const applicationTypes = useApplicationTypes()
const applicationLabels = computed(() =>
  Object.fromEntries(applicationTypes.value.map((type) => [type.id, type.label])),
)
const categories: ApplicationCategory[] = [
  'all',
  ...applicationTypes.value.map((type) => type.id),
  'dynamic',
]
const tabs = computed(() => [
  { id: 'all' as const, label: t('ui.all_applications') },
  ...applicationTypes.value.map(({ id, label }) => ({ id, label })),
  { id: 'dynamic' as const, label: t('ui.dynamic_applications') },
])
const sorts = ['newest', 'oldest', 'name_ascending', 'name_descending'] as const
const sortLabels = computed(() => ({
  newest: t('ui.newest_applications_first'),
  oldest: t('ui.oldest_applications_first'),
  name_ascending: t('ui.names_a_to_z'),
  name_descending: t('ui.names_z_to_a'),
}))
const sizes = [25, 50, 100]
const registry = usePagedQuery({
  filters: { tab: 'all', q: '', sort: '', page_size: '' },
  addressed: true,
  preserveDraft: true,
  /** 读取服务器过滤后的应用页面或激活独立的动态视图 */
  async read(filters, page, signal) {
    const category = knownCategory(filters.tab)

    // 动态注册应用由独立目录分页，普通应用列表在这个标签下无需发起查询
    if (category === 'dynamic') return { items: [], total: 0, page: 1, page_size: 25 }
    return directory.read(
      {
        page,
        q: filters.q.trim() || undefined,
        application_type: category !== 'all' ? category : undefined,
        sort: sorts.find((option) => option === filters.sort),
        page_size: sizes.find((size) => String(size) === filters.page_size),
      },
      signal,
    )
  },
})
const { items: clients, total, page, pageSize, draft: filters } = registry
const category = computed<ApplicationCategory>({
  /** 显示最近接受的记录的分类 */
  get: () => knownCategory(registry.filters.value.tab),
  /** 应用所选的类别，从第一页开始 */
  set: (value) => void applyFilters(value),
})
const totalPages = computed(() => Math.max(1, Math.ceil(total.value / (pageSize.value || 25))))
const firstApplication = computed(
  () => category.value === 'all' && !registry.filters.value.q && !total.value,
)

// 记住本次浏览应用目录时的地址，打开详情后可回到同一标签、页码和筛选条件
const origin = useListReturn('/admin/clients')
watch(() => route.fullPath, origin.remember, { immediate: true })
onMounted(registry.start)

/** 解析地址中指定的类别 */
function knownCategory(value: string): ApplicationCategory {
  return categories.find((candidate) => value === candidate) || 'all'
}

/** 将类别、搜索和显示选项合并为一个新的列表位置 */
function applyFilters(tab: ApplicationCategory) {
  filters.tab = tab
  filters.q = filters.q.trim()
  return registry.search()
}

/** 当前显示的类别内的搜索 */
function search() {
  return applyFilters(category.value)
}
</script>
<template>
  <div>
    <PageHeading
      eyebrow="APPLICATIONS"
      :title="t('ui.applications')"
      :description="t('ui.manage_connected_applications_so_users_can_sign_in_with_one')"
      ><div class="flex flex-wrap gap-3">
        <NuxtLink to="/admin/clients/new" class="btn btn-primary"
          ><AppIcon name="plus" :size="17" />{{ t('ui.create_application') }}</NuxtLink
        >
      </div></PageHeading
    >
    <AppTabs v-model="category" :tabs="tabs" :label="t('ui.application_categories')">
      <DynamicApplications v-if="category === 'dynamic'" />
      <template v-else>
        <form class="mb-5 flex flex-wrap items-end gap-3" @submit.prevent="search">
          <label class="field min-w-48 grow">
            {{ t('ui.search_applications_by_name_or_client_id') }}
            <DirectorySearchInput v-model="filters.q" class="input h-12" />
          </label>
          <label class="field">
            {{ t('ui.sort_applications') }}
            <select v-model="filters.sort" class="select h-12" @change="search">
              <option :value="filters.sort === 'newest' ? 'newest' : ''">
                {{ sortLabels.newest }}
              </option>
              <option v-for="sort in sorts.slice(1)" :key="sort" :value="sort">
                {{ sortLabels[sort] }}
              </option>
            </select>
          </label>
          <label class="field">
            {{ t('ui.applications_per_page') }}
            <select v-model="filters.page_size" class="select h-12" @change="search">
              <option :value="filters.page_size === '25' ? '25' : ''">25</option>
              <option value="50">50</option>
              <option value="100">100</option>
            </select>
          </label>
          <button type="submit" class="btn btn-outline h-12" :disabled="registry.loading.value">
            {{ t('ui.search') }}
          </button>
        </form>
        <ReadState
          :class="{ panel: !registry.loaded.value || !clients.length || registry.error.value }"
          :loading="registry.loading.value"
          :loaded="registry.loaded.value"
          :error="registry.error.value"
          :empty="!clients.length"
          :loading-text="t('ui.loading_applications')"
          @retry="registry.retry"
        >
          <template #empty>
            <div v-if="firstApplication" class="empty-state">
              <AppIcon name="grid" :size="35" class="mx-auto mb-4 text-muted" />
              <h2 class="mb-2 font-medium text-base-content">
                {{ t('ui.start_with_your_first_application') }}
              </h2>
              <p>{{ t('ui.add_your_first_application_to_enable_unified_sign_in') }}</p>
              <NuxtLink to="/admin/clients/new" class="btn btn-primary btn-sm mt-5">{{
                t('ui.create_application')
              }}</NuxtLink>
            </div>
            <p v-else class="empty-state">
              {{
                registry.filters.value.q || total
                  ? t('ui.no_matching_applications')
                  : t('ui.no_applications_in_this_category')
              }}
            </p>
          </template>
          <div class="grid gap-5 xl:grid-cols-2">
            <article v-for="client in clients" :key="client.client_id" class="panel p-6">
              <div class="flex items-start gap-3">
                <span class="grid h-12 w-12 place-items-center rounded-xl bg-base-200 text-primary"
                  ><AppIcon name="grid" :size="23"
                /></span>
                <div class="min-w-0">
                  <h2 class="section-title truncate">
                    <NuxtLink :to="`/admin/clients/${client.client_id}`">{{
                      contentText(client.name, client.name_i18n)
                    }}</NuxtLink>
                  </h2>
                  <p class="mono muted mt-1 text-[11px]">{{ client.client_id }}</p>
                  <p class="muted mt-2 text-sm">
                    {{ applicationLabels[client.application_type] }}
                  </p>
                </div>
                <span class="pill ml-auto shrink-0" :class="client.disabled && 'pill-off'">{{
                  client.disabled ? t('ui.disabled') : t('ui.enabled')
                }}</span>
              </div>
              <div class="mt-5 rounded-lg bg-base-200 p-3">
                <p class="muted mb-2 text-[10px]">{{ t('ui.sign_in_redirect_uris') }}</p>
                <p
                  v-for="uri in client.redirect_uris"
                  :key="uri"
                  class="mono break-all text-[11px] leading-relaxed text-muted"
                >
                  {{ uri }}
                </p>
              </div>
              <NuxtLink
                :to="`/admin/clients/${client.client_id}`"
                class="btn btn-outline btn-sm mt-5"
                >{{ t('ui.view_application_details') }}<AppIcon name="arrow" :size="16"
              /></NuxtLink>
            </article>
          </div>
        </ReadState>
        <PageControls
          v-if="registry.loaded.value && (total || page > 1)"
          :page="page"
          :total="total"
          :summary="t('ui.page_0_of_1', { 0: page, 1: totalPages })"
          :previous="registry.hasPrevious.value"
          :next="registry.hasNext.value"
          :busy="registry.loading.value"
          @turn="registry.turn"
        />
      </template>
    </AppTabs>
  </div>
</template>
