<script setup lang="ts">
import type { ManagementCredential } from '@cerunite/sdk/api'
const { t } = useLocale()
definePageMeta({ middleware: 'admin' })
useHead(() => ({ title: t('ui.management_credentials') }))
const sdk = useCeruniteAPI('admin')
const { busy, error, success, run, mutate } = useConfirmedMutation()
const inventory = usePagedQuery({
  filters: {},
  /** 读取一页管理凭据 */
  read: (_filters, page, signal) =>
    sdk.call('getAdminManagementCredentials', { signal, query: { page } }),
})
const { items, start: load } = inventory
const name = ref(''),
  days = ref(90)

// 区分正在签发和已经返回但尚未确认保存的凭据，避免下一次操作覆盖明文
const delivery = useOneTimeCredential()
const { secret: issued, pending: uncollected, clear: clearSecret } = delivery

/** 保持当前密钥的可用性，直到它被收集 */
const canChange = () => !uncollected.value

/** 验证管理凭据是否仍然可用 */
function active(item: ManagementCredential) {
  return !item.revoked_at && new Date(item.expires_at).getTime() > Date.now()
}

onMounted(load)
/** 创建用于显式收集的管理凭据 */
async function create() {
  // 管理凭据的密钥只随创建响应返回，先交给一次性展示组件，再刷新凭据清单
  await run(async () => {
    const result = await delivery.issueAndCollect(
      () =>
        sdk.call('postAdminManagementCredentials', {
          body: { name: name.value, expires_in_days: days.value },
        }),
      (issued) => issued.client_secret,
    )
    if (!result) return
    name.value = ''
    await inventory.restart()
  })
}
/** 旋转选定的凭据 */
async function rotate(item: ManagementCredential) {
  await mutate(
    {
      title: t('ui.rotate_the_secret_of_0', { 0: item.name }),
      message: t('ui.rotation_immediately_invalidates_the_old_secret_and_all_issued_management'),
      action: t('ui.rotate_secret'),
      danger: true,
    },
    async () => {
      const result = await delivery.issueAndCollect(
        () =>
          sdk.call('postAdminManagementCredentialsByIdRotate', { params: { id: item.client_id } }),
        (issued) => issued.client_secret,
      )
      if (result) await inventory.refresh()
    },
    { current: canChange },
  )
}
/** 在确认后撤销选定的管理凭据 */
async function revoke(item: ManagementCredential) {
  await mutate(
    {
      title: t('ui.revoke_the_credential_0', { 0: item.name }),
      message: t(
        'ui.revocation_immediately_stops_management_access_for_programs_using_this_credential',
      ),
      action: t('ui.revoke_credential'),
      danger: true,
      phrase: item.name,
      phraseLabel: t('ui.enter_the_credential_name_to_confirm'),
    },
    () => sdk.call('deleteAdminManagementCredentialsById', { params: { id: item.client_id } }),
    {
      current: canChange,
      message: t('ui.management_credential_revoked'),
      refresh: inventory.refresh,
    },
  )
}
</script>
<template>
  <div>
    <PageHeading
      eyebrow="MANAGEMENT CREDENTIALS"
      :title="t('ui.management_credentials')"
      :description="t('ui.authorise_trusted_backend_programs_to_manage_users_and_applications')"
    />
    <p class="muted mb-5 text-sm leading-relaxed">
      {{ t('ui.share_credentials_only_with_trusted_backend_programs_administrator_access_and') }}
    </p>

    <FormFeedback :error="error" :success="success" class="mb-5" />
    <OneTimeSecret
      :value="issued"
      :title="t('ui.save_your_new_secret')"
      :hint="t('ui.the_secret_is_shown_only_once_save_it_now_and')"
      :label="t('ui.client_secret')"
      @acknowledged="clearSecret"
    />
    <form class="field-grid panel mb-6 grid gap-4 p-6 sm:grid-cols-3" @submit.prevent="create">
      <label class="field"
        >{{ t('ui.credential_name')
        }}<input
          v-model.trim="name"
          class="input"
          required
          v-bind="codePointLimit(80)"
          autocomplete="off"
          :disabled="busy || uncollected"
      /></label>
      <label class="field"
        >{{ t('ui.valid_for_days_1_365')
        }}<input
          v-model.number="days"
          class="input"
          type="number"
          min="1"
          max="365"
          required
          :disabled="busy || uncollected"
      /></label>
      <div class="field-action flex items-end">
        <button type="submit" class="btn btn-primary h-12" :disabled="busy || uncollected">
          {{ t('ui.create_credential') }}
        </button>
      </div>
      <p class="muted text-xs sm:col-span-3">
        {{ t('ui.create_up_to_100_active_credentials_programs_must_reconnect_after') }}
      </p>
    </form>
    <section class="panel">
      <ReadState
        class="divide-y divide-base-300"
        :loading="inventory.loading.value"
        :loaded="inventory.loaded.value"
        :error="inventory.error.value"
        :empty="!items.length"
        :loading-text="t('ui.loading_machine_credentials')"
        :empty-text="t('ui.no_management_credentials_yet')"
        @retry="inventory.retry"
      >
        <article
          v-for="item in items"
          :key="item.client_id"
          class="flex flex-wrap items-start gap-4 p-6"
        >
          <div class="min-w-0 flex-1 space-y-2">
            <h2 class="section-title break-words">
              {{ item.name }}
              <span class="pill">{{ active(item) ? t('ui.active_2') : t('ui.inactive') }}</span>
            </h2>
            <p class="mono break-all text-xs">Client ID: {{ item.client_id }}</p>
            <p class="muted text-xs">
              {{ t('ui.created_on_0', { 0: displayDate(item.created_at) }) }}
            </p>
            <p class="muted text-xs">
              {{ t('ui.expires_on_0', { 0: displayDate(item.expires_at) }) }}
            </p>
            <p class="muted text-xs">
              {{
                t('ui.last_authenticated_0', {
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
            v-if="active(item)"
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
    <p class="muted mt-4 text-xs">{{ t('ui.view_active_credentials_and_recent_usage') }}</p>
  </div>
</template>
