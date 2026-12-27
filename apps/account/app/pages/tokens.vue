<script setup lang="ts">
import type { PersonalToken } from '@cerunite/sdk/api'
const { t } = useLocale()
definePageMeta({ middleware: 'auth' })
useHead(() => ({ title: t('ui.personal_access_tokens') }))
const sdk = useCeruniteAPI('account')
const { busy, error, success, run, mutate } = useConfirmedMutation()
const inventory = usePagedQuery({
  filters: {},
  clampPage: true,
  /** 读取账号的令牌元数据 */
  read: (_filters, page, signal) =>
    sdk.call('getAccountPersonalTokens', { signal, query: { page } }),
})
const { items, start: load } = inventory
const name = ref(''),
  days = ref(30)
const statusFilter = ref<'all' | 'active' | 'inactive'>('all')
const query = ref('')
const createModal = ref<{ open: boolean; showModal: () => void; close: () => void } | null>(null)
const createOpen = ref(false)
const multiPage = computed(() => inventory.hasPrevious.value || inventory.hasNext.value)
const activeCount = computed(() => items.value.filter((item) => item.usable).length)
const filteredItems = computed(() => {
  const keyword = query.value.trim().toLowerCase()
  return items.value.filter((item) => {
    if (statusFilter.value === 'active' && !item.usable) return false
    if (statusFilter.value === 'inactive' && item.usable) return false
    if (keyword && !item.name.toLowerCase().includes(keyword)) return false
    return true
  })
})

// 区分正在签发和已经返回但尚未确认保存的凭据，避免下一次操作覆盖明文
const delivery = useOneTimeCredential()
const { secret: issued, pending: uncollected, clear: clearSecret } = delivery

/** 保持当前令牌可用，直到它被收集 */
const canChange = () => !uncollected.value

onMounted(load)

/** 打开新建令牌弹窗 */
function openCreate() {
  if (busy.value || uncollected.value) return
  error.value = ''
  days.value = 30
  createOpen.value = true
  createModal.value?.showModal()
}

/** 关闭新建令牌弹窗 */
function closeCreate() {
  if (busy.value) return
  error.value = ''
  createOpen.value = false
  createModal.value?.close()
}

/** 同步弹窗关闭后的本地状态 */
function onCreateClosed() {
  if (createOpen.value) error.value = ''
  createOpen.value = false
}

/** 创建个人访问令牌以进行显式收集 */
async function create() {
  // 创建响应是领取令牌明文的机会，交给一次性展示组件后再重新读取列表
  await run(async () => {
    const result = await delivery.issueAndCollect(
      () =>
        sdk.call('postAccountPersonalTokens', {
          body: { name: name.value, expires_in_days: days.value },
        }),
      (issued) => issued.token,
    )
    if (!result) return
    name.value = ''
    days.value = 30
    createOpen.value = false
    createModal.value?.close()
    await inventory.restart()
  })
}
/** 旋转选定的凭据 */
async function rotate(item: PersonalToken) {
  await mutate(
    {
      title: t('ui.rotate_the_personal_access_token'),
      message: t('ui.rotation_immediately_invalidates_the_old_token_without_changing_its_expiry'),
      action: t('ui.rotate_token'),
      danger: true,
    },
    async () => {
      const result = await delivery.issueAndCollect(
        () => sdk.call('postAccountPersonalTokensByIdRotate', { params: { id: item.id } }),
        (issued) => issued.token,
      )
      if (result) await inventory.refresh()
    },
    { current: canChange },
  )
}
/** 在确认后撤销选定的个人访问令牌 */
async function revoke(item: PersonalToken) {
  await mutate(
    {
      title: t('ui.revoke_the_personal_access_token'),
      message: t('ui.programs_using_this_token_will_immediately_lose_access_after_revocation'),
      action: t('ui.revoke_token'),
      danger: true,
    },
    () => sdk.call('deleteAccountPersonalTokensById', { params: { id: item.id } }),
    {
      current: canChange,
      message: t('ui.personal_access_token_revoked'),
      refresh: inventory.refresh,
    },
  )
}
</script>
<template>
  <div>
    <header class="mb-7 flex flex-wrap items-end justify-between gap-4">
      <div>
        <p class="eyebrow mb-2.5">PERSONAL ACCESS TOKENS</p>
        <div class="flex flex-wrap items-center gap-3">
          <h1 class="page-title">{{ t('ui.personal_access_tokens') }}</h1>
          <span v-if="inventory.loaded.value" class="pill-muted mono">
            {{
              multiPage
                ? t('ui.total_tokens_count', { 0: inventory.total.value })
                : t('ui.active_tokens_quota', { 0: activeCount })
            }}
          </span>
        </div>
        <p class="page-subtitle">
          {{ t('ui.let_trusted_programs_view_your_profile_and_manage_devices_and') }}
        </p>
      </div>
      <button
        type="button"
        data-open-create-token
        class="btn btn-primary min-h-11 sm:btn-sm sm:min-h-0"
        :disabled="busy || uncollected"
        @click="openCreate"
      >
        <AppIcon name="plus" :size="16" />
        {{ t('ui.create_token') }}
      </button>
    </header>

    <FormFeedback :error="createOpen ? '' : error" :success="success" class="mb-5" />
    <OneTimeSecret
      :value="issued"
      :title="t('ui.save_your_new_token')"
      :hint="t('ui.the_full_token_is_shown_only_once_you_cannot_retrieve')"
      :label="t('ui.new_token')"
      @acknowledged="clearSecret"
    />

    <section class="panel overflow-hidden">
      <div
        v-if="items.length"
        class="flex flex-wrap items-center justify-between gap-3 border-b border-base-300 px-5 py-3.5"
      >
        <div class="flex flex-wrap gap-1.5" role="group" :aria-label="t('ui.filter_tokens')">
          <button
            v-for="tab in [
              { id: 'all', label: t('ui.filter_all') },
              { id: 'active', label: t('ui.active_2') },
              { id: 'inactive', label: t('ui.inactive') },
            ] as const"
            :key="tab.id"
            type="button"
            class="btn min-h-10 rounded-full px-3.5 sm:btn-xs sm:min-h-0 sm:px-3"
            :class="statusFilter === tab.id ? 'btn-primary' : 'btn-ghost'"
            :aria-pressed="statusFilter === tab.id"
            @click="statusFilter = tab.id"
          >
            {{ tab.label }}
          </button>
        </div>
        <input
          v-model="query"
          name="token_search"
          type="search"
          class="input input-sm min-h-10 w-full sm:min-h-9 sm:w-56"
          :placeholder="t('ui.search_tokens_placeholder')"
          :aria-label="t('ui.search_tokens_placeholder')"
        />
      </div>

      <ReadState
        class="divide-y divide-base-300"
        :loading="inventory.loading.value"
        :loaded="inventory.loaded.value"
        :error="inventory.error.value"
        :empty="!filteredItems.length"
        :loading-text="t('ui.loading_tokens')"
        :empty-text="
          items.length ? t('ui.no_matching_tokens') : t('ui.no_personal_access_tokens_yet')
        "
        @retry="inventory.retry"
      >
        <article
          v-for="item in filteredItems"
          :key="item.id"
          class="flex flex-wrap items-center gap-4 px-6 py-4"
        >
          <div class="min-w-0 flex-1 space-y-1.5">
            <div class="flex flex-wrap items-center gap-2.5">
              <h2 class="break-words text-sm font-semibold">{{ item.name }}</h2>
              <span class="pill" :class="!item.usable && 'pill-off'">
                {{ item.usable ? t('ui.active_2') : t('ui.inactive') }}
              </span>
            </div>
            <p class="muted text-xs tabular-nums">
              {{ t('ui.created_on_0', { 0: displayDate(item.created_at) }) }} ·
              {{ t('ui.expires_on_0', { 0: displayDate(item.expires_at) }) }} ·
              {{
                t('ui.last_used_0', {
                  0: item.last_used_at ? displayDate(item.last_used_at) : t('ui.never_used'),
                })
              }}
            </p>
            <p v-if="item.rotated_at" class="muted text-xs tabular-nums">
              {{ t('ui.last_rotated_on_0', { 0: displayDate(item.rotated_at) }) }}
            </p>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <button
              type="button"
              v-if="item.usable"
              class="btn btn-outline min-h-10 sm:btn-sm sm:min-h-0"
              :disabled="busy || uncollected"
              @click="rotate(item)"
            >
              {{ t('ui.rotate') }}
            </button>
            <button
              type="button"
              v-if="!item.revoked_at"
              class="btn btn-ghost min-h-10 text-error sm:btn-sm sm:min-h-0"
              :disabled="busy || uncollected"
              @click="revoke(item)"
            >
              {{ t('ui.revoke') }}
            </button>
          </div>
        </article>
      </ReadState>
      <PageControls
        v-if="multiPage"
        :page="inventory.page.value"
        :total="inventory.total.value"
        :previous="inventory.hasPrevious.value"
        :next="inventory.hasNext.value"
        :busy="busy || inventory.loading.value"
        @turn="inventory.turn"
      />
    </section>

    <AppDialogue
      ref="createModal"
      labelled-by="create-token-title"
      :blocked="busy"
      :dismiss="closeCreate"
      @close="onCreateClosed"
    >
      <form class="modal-box space-y-4" @submit.prevent="create">
        <div class="flex items-start justify-between gap-3">
          <div>
            <h2 id="create-token-title" class="section-title">{{ t('ui.create_token') }}</h2>
            <p class="muted mt-1 text-xs leading-relaxed">
              {{ t('ui.share_it_only_with_trusted_programs_it_cannot_change_your') }}
            </p>
          </div>
          <button
            type="button"
            class="btn btn-ghost btn-square sm:btn-sm"
            :aria-label="t('ui.close')"
            :disabled="busy"
            @click="closeCreate"
          >
            <AppIcon name="close" :size="17" />
          </button>
        </div>
        <FormFeedback :error="error" />
        <label class="field"
          >{{ t('ui.token_name')
          }}<input
            v-model.trim="name"
            name="token_name"
            class="input"
            required
            v-bind="codePointLimit(80)"
            autocomplete="off"
            spellcheck="false"
            :disabled="busy || uncollected"
        /></label>
        <label class="field"
          >{{ t('ui.valid_for_days_1_90')
          }}<input
            v-model.number="days"
            name="token_days"
            class="input tabular-nums"
            type="number"
            min="1"
            max="90"
            required
            :disabled="busy || uncollected"
        /></label>
        <p class="muted text-xs leading-relaxed">
          {{ t('ui.create_up_to_20_active_tokens_create_new_ones_after') }}
        </p>
        <div class="flex flex-wrap justify-end gap-2.5 pt-1">
          <button type="button" class="btn btn-ghost" :disabled="busy" @click="closeCreate">
            {{ t('ui.cancel') }}
          </button>
          <button type="submit" class="btn btn-primary" :disabled="busy || uncollected">
            {{ t('ui.create_token') }}
          </button>
        </div>
      </form>
    </AppDialogue>
  </div>
</template>
