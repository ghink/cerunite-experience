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
    <div class="space-y-8">
      <section id="identities" class="scroll-mt-24" aria-labelledby="identities-heading">
        <div class="mb-4">
          <h2 id="identities-heading" class="section-title">{{ t('ui.platform_identities') }}</h2>
          <p class="muted mt-2 text-sm leading-relaxed">
            {{ t('ui.link_wechat_or_alipay_mini_programs_and_manage_your_account') }}
          </p>
        </div>
        <ReadState
          class="panel divide-y divide-base-300"
          :loading="linked.loading.value"
          :loaded="linked.loaded.value"
          :error="linked.error.value"
          :empty="!identities.length"
          :loading-text="t('ui.loading_platform_identities')"
          @retry="linked.retry"
        >
          <template #empty>
            <div class="empty-state">
              <AppIcon name="users" :size="32" class="mx-auto mb-4 text-muted" />
              <p>
                {{ t('ui.no_platform_identities_linked_start_sign_in_from_a_connected') }}
              </p>
            </div>
          </template>
          <template #default>
            <div v-for="item in identities" :key="item.id" class="space-y-3 p-6">
              <div class="flex flex-wrap items-start justify-between gap-4">
                <div class="min-w-0 space-y-2">
                  <h3 class="font-medium">{{ platforms[item.platform] }}</h3>
                  <p class="mono break-all text-xs">{{ t('ui.appid_0', { 0: item.app_id }) }}</p>
                  <p class="muted text-xs">
                    {{ t('ui.linked_on_0', { 0: displayDate(item.created_at) }) }}
                  </p>
                </div>
                <button
                  type="button"
                  class="btn btn-outline btn-sm"
                  :disabled="busy"
                  @click="unlink(item.id)"
                >
                  {{ t('ui.unlink_2') }}
                </button>
              </div>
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
      <section id="applications" class="scroll-mt-24" aria-labelledby="applications-heading">
        <div class="mb-4">
          <h2 id="applications-heading" class="section-title">
            {{ t('ui.authorised_applications') }}
          </h2>
          <p class="muted mt-2 text-sm leading-relaxed">
            {{ t('ui.see_which_products_you_have_authorised_and_choose_which_connections') }}
          </p>
        </div>
        <ReadState
          :class="{ panel: !granted.loaded.value || !apps.length || granted.error.value }"
          :loading="granted.loading.value"
          :loaded="granted.loaded.value"
          :error="granted.error.value"
          :empty="!apps.length"
          :loading-text="t('ui.loading_application_access')"
          @retry="granted.retry"
        >
          <template #empty>
            <div class="empty-state">
              <AppIcon name="grid" :size="32" class="mx-auto mb-4 text-muted" />
              <h3 class="mb-2 font-medium text-base-content">
                {{ t('ui.no_connected_applications_yet') }}
              </h3>
              <p>
                {{ t('ui.applications_will_appear_here_after_you_sign_in_with_0', { 0: brand }) }}
              </p>
            </div>
          </template>
          <div class="grid gap-5 md:grid-cols-2">
            <article
              v-for="app in apps"
              :key="app.client_id"
              class="panel flex min-w-0 flex-col p-6"
            >
              <div class="mb-4 flex items-center gap-3">
                <span
                  class="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-base-200 text-primary"
                  ><AppIcon name="grid"
                /></span>
                <h3 class="section-title min-w-0 break-words">
                  {{ contentText(app.name, app.name_i18n) }}
                </h3>
              </div>
              <p class="muted text-xs">
                {{ t('ui.authorised_on_0', { 0: displayDate(app.created_at) }) }}
              </p>
              <div class="mb-5 mt-4 flex flex-wrap gap-2">
                <span
                  v-for="scope in app.scopes"
                  :key="scope"
                  class="badge badge-ghost badge-sm h-auto max-w-full whitespace-normal break-all"
                  >{{ scopeName(scope) }}</span
                >
              </div>
              <button
                type="button"
                class="btn btn-outline btn-sm mt-auto self-start border-base-300 text-error"
                :disabled="busy"
                @click="revoke(app.client_id)"
              >
                {{ t('ui.revoke_access') }}
              </button>
            </article>
          </div>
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
