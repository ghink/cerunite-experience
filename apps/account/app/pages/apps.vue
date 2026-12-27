<script setup lang="ts">
const { t } = useLocale()
const { text: contentText } = useContentText()
const { name: brand } = useBranding()
const scopeName = useScopeNames()
definePageMeta({ middleware: 'auth' })
useHead(() => ({ title: t('ui.account_connections') }))
const sdk = useCeruniteAPI('account')

// 撤回应用授权和解除平台身份绑定会影响后续登录，这两项操作都先显示确认提示
const { busy, error, success, mutate } = useConfirmedMutation()
const linked = usePagedQuery({
  filters: {},
  clampPage: true,
  /** 读取与账号关联的平台身份 */
  read: (_filters, page, signal) => sdk.call('getAccountIdentities', { signal, query: { page } }),
})
const granted = usePagedQuery({
  filters: {},
  clampPage: true,
  /** 读取账号已授权的应用 */
  read: (_filters, page, signal) => sdk.call('getAccountApps', { signal, query: { page } }),
})
const { items: identities, start: loadIdentities } = linked
const { items: apps, start: loadApps } = granted
const platforms = computed<Record<string, string>>(() => ({
  wechat: t('ui.wechat_mini_program'),
  alipay: t('ui.alipay_mini_program'),
}))

/** 提取应用首字作为品牌徽标 */
function appInitial(name: string) {
  return Array.from(name.trim())[0]?.toUpperCase() || 'A'
}

onMounted(() => Promise.all([loadIdentities(), loadApps()]))

/** 解除已确认的平台身份链接，并再次读取身份信息 */
function unlink(id?: string) {
  if (!id) return
  return mutate(
    {
      title: t('ui.unlink_the_platform_identity'),
      message: t('ui.after_unlinking_this_mini_program_identity_can_no_longer_sign'),
      action: t('ui.confirm_unlinking'),
      danger: true,
    },
    () => sdk.call('deleteAccountIdentitiesById', { params: { id } }),
    {
      message: t('ui.platform_identity_unlinked_related_mini_program_sessions_revoked'),
      refresh: linked.refresh,
    },
  )
}

/** 在确认后撤销某个应用的授权，并再次读取该应用的信息 */
function revoke(id: string) {
  return mutate(
    {
      title: t('ui.revoke_application_access'),
      message: t('ui.after_revocation_this_application_must_obtain_your_permission_again_to'),
      action: t('ui.revoke_access'),
      danger: true,
    },
    () => sdk.call('deleteAccountAppsById', { params: { id } }),
    { message: t('ui.application_access_revoked'), refresh: granted.refresh },
  )
}
</script>
<template>
  <div>
    <PageHeading
      eyebrow="ACCOUNT CONNECTIONS"
      :title="t('ui.account_connections')"
      :description="t('ui.manage_the_platform_identities_you_sign_in_with_and_the')"
    />

    <FormFeedback :error="error" :success="success" class="mb-5" />
    <div class="space-y-6">
      <section
        id="identities"
        class="panel scroll-mt-24 overflow-hidden"
        aria-labelledby="identities-heading"
      >
        <div class="panel-head">
          <div>
            <h2 id="identities-heading" class="section-title">{{ t('ui.platform_identities') }}</h2>
            <p class="muted mt-1 text-xs">
              {{ t('ui.link_wechat_or_alipay_mini_programs_and_manage_your_account') }}
            </p>
          </div>
          <span v-if="linked.loaded.value" class="pill-muted mono">{{ linked.total.value }}</span>
        </div>
        <ReadState
          class="divide-y divide-base-300"
          :loading="linked.loading.value"
          :loaded="linked.loaded.value"
          :error="linked.error.value"
          :empty="!identities.length"
          :loading-text="t('ui.loading_platform_identities')"
          @retry="linked.retry"
        >
          <template #empty>
            <div class="empty-state">
              <AppIcon name="users" :size="30" class="mx-auto mb-3 text-muted" />
              <p class="mx-auto max-w-md text-sm">
                {{ t('ui.no_platform_identities_linked_start_sign_in_from_a_connected') }}
              </p>
            </div>
          </template>
          <template #default>
            <div
              v-for="item in identities"
              :key="item.id"
              class="flex flex-wrap items-center gap-4 px-6 py-4"
            >
              <span
                class="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-success-soft text-sm font-bold text-success"
                aria-hidden="true"
              >
                {{ appInitial(platforms[item.platform] || item.platform) }}
              </span>
              <div class="min-w-0 flex-1 space-y-1">
                <div class="flex flex-wrap items-center gap-2">
                  <h3 class="text-sm font-semibold">
                    {{ platforms[item.platform] || item.platform }}
                  </h3>
                  <span class="pill">{{ t('ui.linked_badge') }}</span>
                </div>
                <p class="mono muted break-all text-xs">
                  <span translate="no">{{ t('ui.appid_0', { 0: item.app_id }) }}</span> ·
                  {{ t('ui.linked_on_0', { 0: displayDate(item.created_at) }) }}
                </p>
              </div>
              <button
                type="button"
                class="btn btn-ghost min-h-10 text-error sm:btn-sm sm:min-h-0"
                :disabled="busy"
                @click="unlink(item.id)"
              >
                {{ t('ui.unlink_2') }}
              </button>
            </div>
          </template>
        </ReadState>
        <PageControls
          v-if="linked.hasPrevious.value || linked.hasNext.value"
          :page="linked.page.value"
          :total="linked.total.value"
          :previous="linked.hasPrevious.value"
          :next="linked.hasNext.value"
          :busy="busy || linked.loading.value"
          @turn="linked.turn"
        />
      </section>

      <section
        id="applications"
        class="panel scroll-mt-24 overflow-hidden"
        aria-labelledby="applications-heading"
      >
        <div class="panel-head">
          <div>
            <h2 id="applications-heading" class="section-title">
              {{ t('ui.authorised_applications') }}
            </h2>
            <p class="muted mt-1 text-xs">
              {{ t('ui.see_which_products_you_have_authorised_and_choose_which_connections') }}
            </p>
          </div>
          <span v-if="granted.loaded.value" class="pill-muted mono">{{ granted.total.value }}</span>
        </div>
        <ReadState
          class="divide-y divide-base-300"
          :loading="granted.loading.value"
          :loaded="granted.loaded.value"
          :error="granted.error.value"
          :empty="!apps.length"
          :loading-text="t('ui.loading_application_access')"
          @retry="granted.retry"
        >
          <template #empty>
            <EmptyFolderIllustration
              :title="t('ui.no_connected_applications_yet')"
              :description="
                t('ui.applications_will_appear_here_after_you_sign_in_with_0', { 0: brand })
              "
            />
          </template>
          <article
            v-for="app in apps"
            :key="app.client_id"
            class="flex flex-wrap items-center gap-4 px-6 py-4"
          >
            <span
              class="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-sm font-bold text-primary"
              aria-hidden="true"
            >
              {{ appInitial(contentText(app.name, app.name_i18n)) }}
            </span>
            <div class="min-w-0 flex-1">
              <h3 class="break-words text-sm font-semibold">
                {{ contentText(app.name, app.name_i18n) }}
              </h3>
              <div class="mt-2 flex flex-wrap gap-1.5">
                <span v-for="scope in app.scopes" :key="scope" class="pill-muted">{{
                  scopeName(scope)
                }}</span>
              </div>
              <p class="muted mt-2 text-xs tabular-nums">
                {{ t('ui.authorised_on_0', { 0: displayDate(app.created_at) }) }}
              </p>
            </div>
            <button
              type="button"
              class="btn btn-outline min-h-10 text-error sm:btn-sm sm:min-h-0"
              :disabled="busy"
              @click="revoke(app.client_id)"
            >
              {{ t('ui.revoke_access') }}
            </button>
          </article>
        </ReadState>
        <PageControls
          v-if="granted.hasPrevious.value || granted.hasNext.value"
          :page="granted.page.value"
          :total="granted.total.value"
          :previous="granted.hasPrevious.value"
          :next="granted.hasNext.value"
          :busy="busy || granted.loading.value"
          @turn="granted.turn"
        />
      </section>
    </div>
  </div>
</template>
