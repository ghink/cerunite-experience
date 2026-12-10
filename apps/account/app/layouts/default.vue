<script setup lang="ts">
const { t } = useLocale()
const { name: brand, tagline } = useBranding()
const { user, logout } = useAccount()
const route = useRoute()
const currentPath = computed(() => route.path.replace(/\/$/, '') || '/')
/** 检查导航项是否被选中 */
function active(to: string) {
  return (
    currentPath.value === to ||
    (['/admin/users', '/admin/clients'].includes(to) && currentPath.value.startsWith(`${to}/`))
  )
}
const admin = computed(() => route.path.startsWith('/admin'))
const { leave } = useAdmin()
const drawer = useNavigationDrawer()
const { open: menuOpen } = drawer
watch(() => route.fullPath, drawer.close)
const error = ref('')
const endingSession = ref(false)
let activeLayout = true
onScopeDispose(() => {
  activeLayout = false
})
const personalLinks = useTranslated(() => [
  { to: '/', icon: 'home', label: t('ui.account_overview') },
  { to: '/profile', icon: 'id-card', label: t('ui.profile') },
  { to: '/security', icon: 'shield', label: t('ui.sign_in_and_security') },
  { to: '/devices', icon: 'devices', label: t('ui.devices') },
  { to: '/apps', icon: 'link', label: t('ui.account_connections') },
  { to: '/tokens', icon: 'key', label: t('ui.personal_access_tokens') },
])
const managementLinks = useTranslated(() => [
  { to: '/admin', icon: 'chart', label: t('ui.administration_overview') },
  { to: '/admin/users', icon: 'users', label: t('ui.users') },
  { to: '/admin/deletion-requests', icon: 'review', label: t('ui.account_deletion_review') },
  { to: '/admin/clients', icon: 'grid', label: t('ui.applications') },
  { to: '/admin/credentials', icon: 'server', label: t('ui.management_credentials') },
  { to: '/admin/connectors', icon: 'plug', label: t('ui.connectors') },
  { to: '/admin/platforms', icon: 'link', label: t('ui.platform_integrations') },
  { to: '/admin/audit', icon: 'audit', label: t('ui.audit_log') },
  { to: '/admin/messaging', icon: 'mail', label: t('ui.sms_and_email') },
  { to: '/admin/settings', icon: 'sliders', label: t('ui.account_and_security_settings') },
])
const links = computed(() => [...personalLinks, ...(user.value?.admin ? managementLinks : [])])
/** 在会话活动结束时，如果失败则显示失败状态，该状态在布局激活期间保持可见 */
async function finishSession(end: () => Promise<void>) {
  if (endingSession.value) return
  endingSession.value = true
  error.value = ''
  try {
    await end()
  } catch (failure) {
    if (activeLayout) error.value = apiErrorMessage(failure)
  } finally {
    endingSession.value = false
  }
}

/** 返回个人账号视图 */
function leaveManagement() {
  return finishSession(leave)
}

/** 终止浏览器账号会话 */
function signOut() {
  return finishSession(logout)
}
</script>
<template>
  <div class="app-shell">
    <a
      href="#main-content"
      class="sr-only focus:not-sr-only focus:fixed focus:z-50 focus:bg-base-100 focus:p-4"
      >{{ t('ui.skip_to_main_content') }}</a
    >
    <div
      v-if="drawer.modal.value"
      class="fixed inset-0 z-30 bg-black/20 lg:hidden"
      @click="drawer.close"
    />
    <aside
      id="account-navigation"
      :ref="drawer.panel"
      class="sidebar"
      :class="{ 'sidebar-open': menuOpen }"
      :inert="drawer.hidden.value"
      :aria-hidden="drawer.hidden.value ? true : undefined"
      :role="drawer.modal.value ? 'dialog' : undefined"
      :aria-modal="drawer.modal.value ? true : undefined"
      :aria-label="t('ui.main_navigation')"
      tabindex="-1"
    >
      <BrandMark />
      <div class="mt-12">
        <p class="eyebrow mb-4 px-4">{{ t('ui.my_account') }}</p>
        <nav :aria-label="t('ui.main_navigation')" class="space-y-2">
          <NuxtLink
            v-for="link in personalLinks"
            :key="link.to"
            :to="link.to"
            class="nav-item"
            :class="{ active: active(link.to) }"
            @click="drawer.close"
          >
            <AppIcon :name="link.icon" /><span>{{ link.label }}</span>
          </NuxtLink>
        </nav>
        <template v-if="user?.admin">
          <p class="eyebrow mb-3 mt-7 px-4">{{ t('ui.administration_2') }}</p>
          <nav :aria-label="t('ui.administration_navigation')" class="space-y-2">
            <NuxtLink
              v-for="link in managementLinks"
              :key="link.to"
              :to="link.to"
              class="nav-item"
              :class="{ active: active(link.to) }"
              @click="drawer.close"
            >
              <AppIcon :name="link.icon" /><span>{{ link.label }}</span>
            </NuxtLink>
          </nav>
        </template>
      </div>
      <div class="mt-auto pt-6">
        <div class="mb-6 rounded-xl border border-base-300 bg-base-200 p-4">
          <AppIcon name="shield" class="mb-3 text-primary" />
          <p class="text-xs font-semibold">
            {{ admin ? t('ui.protect_trust_with_care') : t('ui.your_account_your_control') }}
          </p>
          <p class="muted mt-2 text-xs leading-relaxed">
            {{
              admin
                ? t('ui.critical_actions_are_recorded_so_every_change_can_be_traced')
                : t('ui.review_devices_manage_application_access_and_adjust_security_settings_at')
            }}
          </p>
        </div>
        <div class="border-t border-base-300 pt-5">
          <p class="text-xs text-muted">{{ brand }}</p>
          <p class="mt-1 text-[10px] tracking-wide text-muted">
            {{ tagline || (admin ? t('ui.administration') : t('ui.your_identity_connected')) }}
          </p>
        </div>
      </div>
    </aside>
    <div class="workspace min-w-0 lg:ml-[252px]" :inert="drawer.modal.value">
      <header class="topbar">
        <button
          type="button"
          :ref="drawer.trigger"
          class="btn btn-ghost btn-square lg:hidden"
          :aria-label="t('ui.open_navigation')"
          aria-controls="account-navigation"
          :aria-expanded="drawer.modal.value"
          @click="drawer.toggle"
        >
          <AppIcon name="menu" /></button
        ><span class="min-w-0 truncate text-xs text-muted"
          >{{ admin ? t('ui.administration') : t('ui.personal_account_centre')
          }}<span class="mx-3 text-muted">/</span
          ><span class="text-primary">{{
            links.find((x) => active(x.to))?.label || t('ui.account')
          }}</span></span
        >
        <div class="ml-auto flex shrink-0 items-center gap-2 sm:gap-4">
          <ThemeSelect />
          <LanguageSelect />
          <span class="hidden items-center gap-1.5 text-[11px] text-muted sm:flex"
            ><span class="h-1.5 w-1.5 rounded-full bg-success" />{{
              t('ui.secure_connection')
            }}</span
          >
          <div class="h-7 w-px bg-base-300" />
          <AccountAvatar
            :src="user?.avatar_url"
            :name="user?.display_name || user?.email || ''"
            class="h-9 w-9"
          />
          <span class="hidden max-w-36 truncate text-sm sm:block">{{
            user?.display_name || user?.email || user?.phone
          }}</span
          ><button
            type="button"
            class="btn btn-ghost btn-square btn-sm"
            :aria-label="t('ui.sign_out')"
            :disabled="endingSession"
            @click="signOut"
          >
            <AppIcon name="logout" :size="17" />
          </button>
        </div>
      </header>
      <main
        id="main-content"
        class="mx-auto w-full max-w-[1280px] flex-1 px-5 py-8 sm:px-10 lg:px-12 lg:py-11"
      >
        <FormFeedback :error="error" class="mb-4" />
        <div
          v-if="admin && currentPath !== '/admin/verify'"
          class="mb-5 flex items-center justify-between gap-3 text-xs"
        >
          <span class="text-primary">{{ t('ui.administration_identity_verified') }}</span>
          <button
            type="button"
            class="btn btn-ghost btn-xs"
            :disabled="endingSession"
            @click="leaveManagement"
          >
            {{ t('ui.leave_administration_mode') }}
          </button>
        </div>
        <div class="reveal"><slot /></div>
      </main>
      <footer
        class="mx-auto flex w-full max-w-[1280px] flex-wrap justify-between gap-3 px-5 pb-7 pt-2 text-[11px] text-muted sm:px-10 lg:px-12"
      >
        <span>{{ t('ui.powered_by_cerunite') }}</span>
      </footer>
    </div>
  </div>
</template>
<style scoped>
.app-shell,
.workspace {
  min-height: 100vh;
  min-height: 100dvh;
  background: var(--ui-canvas);
}
.workspace {
  display: flex;
  flex-direction: column;
}
.topbar {
  flex-shrink: 0;
}
.sidebar {
  position: fixed;
  z-index: 40;
  top: 0;
  left: 0;
  bottom: 0;
  display: flex;
  flex-direction: column;
  width: 252px;
  padding: 31px 22px 26px;
  overflow-y: auto;
  background: var(--color-base-100);
  border-right: 1px solid var(--color-base-300);
  transform: translateX(-100%);
  transition: transform 0.2s;
}
.sidebar-open {
  transform: translateX(0);
}
.nav-item {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 14px 16px;
  border-radius: 10px;
  color: var(--ui-muted);
  font-size: 13px;
}
.nav-item:hover {
  background: var(--color-base-200);
}
.nav-item.active {
  color: var(--color-primary);
  background: var(--ui-selection);
  font-weight: 600;
}
.topbar {
  height: 80px;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 0 20px;
  border-bottom: 1px solid var(--color-base-300);
  background: var(--ui-topbar);
}
@media (min-width: 1024px) {
  .sidebar {
    transform: none;
  }
  .topbar {
    padding: 0 48px;
  }
}
</style>
