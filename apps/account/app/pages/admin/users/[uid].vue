<script setup lang="ts">
const { t } = useLocale()
definePageMeta({ middleware: 'admin' })
useHead(() => ({ title: t('ui.user_details') }))
const route = useRoute()
const uid = computed(() => String(route.params.uid))
const editor = useAdminUserEditor(() => uid.value)
const { busy, error, run } = useFeedback()

// 区分正在签发和已经返回但尚未确认保存的凭据，避免下一次操作覆盖明文
const credential = useOneTimeCredential()
const { secret: password, clear: clearPassword } = credential
const sections = [
  'profile',
  'security',
  'sessions',
  'apps',
  'identities',
  'audit',
  'impersonation',
] as const
const activeTab = useRouteTab(sections, 'profile')
const accessed = reactive(new Set<string>())
watch(activeTab, (tab) => accessed.add(tab), { immediate: true })

// 记住打开详情前的列表位置，返回时恢复筛选和分页
const { address: directory } = useListReturn('/admin/users')
const tabLabels = useTranslated((): { id: (typeof sections)[number]; label: string }[] => [
  { id: 'profile', label: t('ui.user_profile') },
  { id: 'security', label: t('ui.sign_in_and_security') },
  { id: 'sessions', label: t('ui.sessions') },
  { id: 'apps', label: t('ui.application_access') },
  { id: 'identities', label: t('ui.platform_identities') },
  { id: 'audit', label: t('ui.user_events') },
  { id: 'impersonation', label: t('ui.impersonate_user') },
])

// 离开编辑页前检查草稿，存在未保存改动时交给用户决定
useUnsavedChangesGuard(() => editor.dirty)
onMounted(() => run(() => editor.load()))

/** 统计列出记录的章节数量，仅针对显示计数的章节 */
function count(tab: string) {
  if (tab === 'sessions') return editor.detail?.session_count
  return tab === 'apps' ? editor.detail?.app_count : undefined
}
const tabs = computed(() => tabLabels.map((tab) => ({ ...tab, count: count(tab.id) })))
</script>
<template>
  <div>
    <NuxtLink :to="directory" class="mb-5 inline-block text-sm text-primary">{{
      t('ui.back_to_users')
    }}</NuxtLink>
    <PageHeading
      eyebrow="USER DETAILS"
      :title="editor.detail?.user.display_name || t('ui.user_details')"
      :description="`UID · ${uid}`"
    >
      <span
        v-if="editor.detail"
        class="pill"
        :class="editor.detail.user.disabled && 'pill-danger'"
        >{{ editor.detail.user.disabled ? t('ui.disabled') : t('ui.active') }}</span
      >
    </PageHeading>
    <FormFeedback v-if="editor.detail" :error="error" class="mb-5" />
    <ReadState
      v-if="editor.refreshError"
      class="panel mb-5"
      :loading="editor.refreshing"
      :loaded="!!editor.detail"
      :error="editor.refreshError"
      :empty="false"
      :loading-text="t('ui.loading_user_details')"
      @retry="editor.refresh"
    />
    <OneTimeSecret
      :value="password"
      :title="t('ui.save_the_initial_password_now')"
      :hint="t('ui.the_password_is_shown_only_once_share_it_securely_with')"
      :label="t('ui.initial_password')"
      @acknowledged="clearPassword"
    />
    <template v-if="editor.detail">
      <div class="mb-6 grid gap-3 sm:grid-cols-3">
        <div class="panel p-4">
          <p class="muted text-xs">{{ t('ui.account_type') }}</p>
          <p class="mt-2 text-sm font-medium">
            {{ editor.detail.user.admin ? t('ui.system_administrator') : t('ui.standard_user')
            }}<span v-if="editor.self" class="muted ml-2">{{ t('ui.you') }}</span>
          </p>
        </div>
        <div class="panel p-4">
          <p class="muted text-xs">{{ t('ui.last_sign_in') }}</p>
          <p class="mt-2 text-sm">
            {{ displayDate(editor.detail.user.last_sign_in_at || undefined) }}
          </p>
        </div>
        <div class="panel p-4">
          <p class="muted text-xs">{{ t('ui.registered') }}</p>
          <p class="mt-2 text-sm">{{ displayDate(editor.detail.user.created_at) }}</p>
        </div>
      </div>
      <AppTabs v-model="activeTab" :tabs="tabs" :label="t('ui.user_detail_categories')">
        <AdminUserProfile v-if="activeTab === 'profile'" :editor="editor" />
        <AdminUserSessions
          v-else-if="activeTab === 'sessions'"
          :key="`sessions:${uid}`"
          :editor="editor"
        />
        <AdminUserGrants v-else-if="activeTab === 'apps'" :key="`apps:${uid}`" :editor="editor" />
        <AdminUserIdentities
          v-else-if="activeTab === 'identities'"
          :key="`identities:${uid}`"
          :editor="editor"
        />
        <AdminUserAudit v-else-if="activeTab === 'audit'" :key="`audit:${uid}`" :uid="uid" />
        <div
          v-if="accessed.has('security')"
          id="managed-account-security"
          :hidden="activeTab !== 'security'"
        >
          <AdminUserSecurity :editor="editor" :credential="credential" />
        </div>
        <div v-if="accessed.has('impersonation')" :hidden="activeTab !== 'impersonation'">
          <AdminImpersonation
            :key="uid"
            :uid="uid"
            :eligible="!editor.detail.user.admin && !editor.detail.user.disabled && !editor.self"
          />
        </div>
      </AppTabs>
    </template>
    <ReadState
      v-else
      class="panel"
      :loading="busy"
      :loaded="false"
      :error="error"
      :empty="false"
      :loading-text="t('ui.loading_user_details')"
      @retry="run(() => editor.load(false))"
    />
  </div>
</template>
