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

// 区分正在签发和已经返回但尚未确认保存的凭据，避免下一次操作覆盖明文
const delivery = useOneTimeCredential()
const { secret: issued, pending: uncollected, clear: clearSecret } = delivery

/** 保持当前令牌可用，直到它被收集 */
const canChange = () => !uncollected.value

onMounted(load)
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
    <PageHeading
      eyebrow="PERSONAL ACCESS TOKENS"
      :title="t('ui.personal_access_tokens')"
      :description="t('ui.let_trusted_programs_view_your_profile_and_manage_devices_and')"
    />
    <p class="muted mb-5 text-sm leading-relaxed">
      {{ t('ui.share_it_only_with_trusted_programs_it_cannot_change_your') }}
    </p>

    <FormFeedback :error="error" :success="success" class="mb-5" />
    <OneTimeSecret
      :value="issued"
      :title="t('ui.save_your_new_token')"
      :hint="t('ui.the_full_token_is_shown_only_once_you_cannot_retrieve')"
      :label="t('ui.new_token')"
      @acknowledged="clearSecret"
    />
    <form class="field-grid panel mb-6 grid gap-4 p-6 sm:grid-cols-3" @submit.prevent="create">
      <label class="field"
        >{{ t('ui.token_name')
        }}<input
          v-model.trim="name"
          class="input"
          required
          v-bind="codePointLimit(80)"
          autocomplete="off"
          :disabled="busy || uncollected"
      /></label>
      <label class="field"
        >{{ t('ui.valid_for_days_1_90')
        }}<input
          v-model.number="days"
          class="input"
          type="number"
          min="1"
          max="90"
          required
          :disabled="busy || uncollected"
      /></label>
      <div class="field-action flex items-end">
        <button type="submit" class="btn btn-primary h-12" :disabled="busy || uncollected">
          {{ t('ui.create_token') }}
        </button>
      </div>
      <p class="muted text-xs sm:col-span-3">
        {{ t('ui.create_up_to_20_active_tokens_create_new_ones_after') }}
      </p>
    </form>
    <section class="panel">
      <ReadState
        class="divide-y divide-base-300"
        :loading="inventory.loading.value"
        :loaded="inventory.loaded.value"
        :error="inventory.error.value"
        :empty="!items.length"
        :loading-text="t('ui.loading_tokens')"
        :empty-text="t('ui.no_personal_access_tokens_yet')"
        @retry="inventory.retry"
      >
        <article v-for="item in items" :key="item.id" class="flex flex-wrap items-start gap-4 p-6">
          <div class="min-w-0 flex-1 space-y-2">
            <h2 class="section-title break-words">
              {{ item.name }}
              <span class="pill">{{ item.usable ? t('ui.active_2') : t('ui.inactive') }}</span>
            </h2>
            <p class="muted text-xs">
              {{ t('ui.created_on_0', { 0: displayDate(item.created_at) }) }}
            </p>
            <p class="muted text-xs">
              {{ t('ui.expires_on_0', { 0: displayDate(item.expires_at) }) }}
            </p>
            <p class="muted text-xs">
              {{
                t('ui.last_used_0', {
                  0: item.last_used_at ? displayDate(item.last_used_at) : t('ui.never_used'),
                })
              }}
            </p>
            <p v-if="item.rotated_at" class="muted text-xs">
              {{ t('ui.last_rotated_on_0', { 0: displayDate(item.rotated_at) }) }}
            </p>
          </div>
          <button
            type="button"
            v-if="item.usable"
            class="btn btn-outline btn-sm"
            :disabled="busy || uncollected"
            @click="rotate(item)"
          >
            {{ t('ui.rotate') }}
          </button>
          <button
            type="button"
            v-if="!item.revoked_at"
            class="btn btn-ghost btn-sm text-error"
            :disabled="busy || uncollected"
            @click="revoke(item)"
          >
            {{ t('ui.revoke') }}
          </button>
        </article>
      </ReadState>
      <PageControls
        v-if="inventory.hasPrevious.value || inventory.hasNext.value"
        :page="inventory.page.value"
        :total="inventory.total.value"
        :previous="inventory.hasPrevious.value"
        :next="inventory.hasNext.value"
        :busy="busy || inventory.loading.value"
        @turn="inventory.turn"
      />
    </section>
    <p class="muted mt-4 text-xs">{{ t('ui.view_active_tokens_and_recent_usage') }}</p>
  </div>
</template>
