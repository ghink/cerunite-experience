<script setup lang="ts">
// cspell:ignore behavior color
const { t } = useLocale()
const { branding, name: brand, tagline } = useBranding()
const { resolved } = useTheme()
const hasCustomLogo = computed(() =>
  Boolean(
    resolved.value === 'dark'
      ? branding.value.brand_logo_light_url || branding.value.brand_logo_url
      : branding.value.brand_logo_url,
  ),
)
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
const corePersonalLinks = useTranslated(() => [
  { to: '/', icon: 'home', label: t('ui.account_overview') },
  { to: '/profile', icon: 'id-card', label: t('ui.profile') },
  { to: '/security', icon: 'shield', label: t('ui.sign_in_and_security') },
  { to: '/devices', icon: 'devices', label: t('ui.devices') },
  { to: '/apps', icon: 'link', label: t('ui.account_connections') },
])
const developerLinks = useTranslated(() => [
  { to: '/tokens', icon: 'key', label: t('ui.personal_access_tokens') },
])
const personalLinks = computed(() => [...corePersonalLinks, ...developerLinks])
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
const links = computed(() => [
  ...personalLinks.value,
  ...(user.value?.admin ? managementLinks : []),
])
const currentLabel = computed(() => links.value.find((x) => active(x.to))?.label || t('ui.account'))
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
      class="fixed inset-0 z-30 bg-black/30 backdrop-blur-[1px] lg:hidden"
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
      <div class="flex items-center justify-between gap-2">
        <div class="flex min-w-0 items-center gap-2.5">
          <BrandMark />
          <div v-if="!hasCustomLogo" class="min-w-0">
            <p class="truncate text-sm font-bold tracking-tight" translate="no">{{ brand }}</p>
            <p class="muted truncate text-xs">
              {{ tagline || (admin ? t('ui.administration') : t('ui.your_identity_connected')) }}
            </p>
          </div>
        </div>
        <button
          type="button"
          class="btn btn-ghost btn-square lg:hidden"
          :aria-label="t('ui.close')"
          @click="drawer.close"
        >
          <AppIcon name="close" :size="18" />
        </button>
      </div>

      <div class="mt-8 flex-1">
        <p class="eyebrow mb-2.5 px-3.5">{{ t('ui.my_account') }}</p>
        <nav :aria-label="t('ui.my_account')" class="space-y-1">
          <NuxtLink
            v-for="link in corePersonalLinks"
            :key="link.to"
            :to="link.to"
            class="nav-item"
            :class="{ active: active(link.to) }"
            :aria-current="active(link.to) ? 'page' : undefined"
            @click="drawer.close"
          >
            <AppIcon :name="link.icon" :size="18" /><span>{{ link.label }}</span>
          </NuxtLink>
        </nav>

        <div class="my-4 border-t border-base-300" />
        <p class="eyebrow mb-2.5 px-3.5">{{ t('ui.developer_section') }}</p>
        <nav :aria-label="t('ui.developer_section')" class="space-y-1">
          <NuxtLink
            v-for="link in developerLinks"
            :key="link.to"
            :to="link.to"
            class="nav-item"
            :class="{ active: active(link.to) }"
            :aria-current="active(link.to) ? 'page' : undefined"
            @click="drawer.close"
          >
            <AppIcon :name="link.icon" :size="18" /><span>{{ link.label }}</span>
          </NuxtLink>
        </nav>

        <template v-if="user?.admin && admin">
          <div class="my-4 border-t border-base-300" />
          <p class="eyebrow mb-2.5 px-3.5">{{ t('ui.administration_2') }}</p>
          <nav :aria-label="t('ui.administration_navigation')" class="space-y-1">
            <NuxtLink
              v-for="link in managementLinks"
              :key="link.to"
              :to="link.to"
              class="nav-item"
              :class="{ active: active(link.to) }"
              :aria-current="active(link.to) ? 'page' : undefined"
              @click="drawer.close"
            >
              <AppIcon :name="link.icon" :size="18" /><span>{{ link.label }}</span>
            </NuxtLink>
          </nav>
        </template>
      </div>

      <div v-if="user?.admin && !admin" class="mt-auto pt-5">
        <NuxtLink
          to="/admin"
          :class="[
            'flex items-center justify-between rounded-xl border border-base-300 bg-base-200/70',
            'px-3.5 py-2.5 text-xs font-semibold text-base-content transition hover:border-primary/40 hover:text-primary',
          ]"
          @click="drawer.close"
        >
          <span>{{ t('ui.administration') }}</span>
          <AppIcon name="arrow" :size="14" />
        </NuxtLink>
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
          <AppIcon name="menu" />
        </button>
        <div class="flex min-w-0 items-center gap-2 text-xs">
          <span class="hidden text-muted sm:inline">{{
            admin ? t('ui.administration') : t('ui.personal_account_centre')
          }}</span>
          <span class="hidden text-muted sm:inline">/</span>
          <span class="truncate text-sm font-semibold text-base-content sm:text-xs sm:text-primary">
            {{ currentLabel }}
          </span>
        </div>
        <div class="ml-auto flex shrink-0 items-center gap-1 sm:gap-2.5">
          <div class="flex items-center gap-0.5 sm:gap-1.5">
            <ThemeSelect />
            <LanguageSelect />
          </div>
          <div class="hidden h-6 w-px bg-base-300 sm:block" />
          <NuxtLink
            to="/profile"
            :aria-label="t('ui.profile')"
            class="flex min-h-11 min-w-11 items-center justify-center gap-2.5 rounded-xl px-1.5 py-1 transition hover:bg-base-200 sm:min-w-0 sm:px-2"
          >
            <AccountAvatar
              :src="user?.avatar_url"
              :name="user?.display_name || user?.email || ''"
              class="h-8 w-8 text-xs"
            />
            <span class="hidden max-w-36 truncate text-sm font-medium sm:block">{{
              user?.display_name || user?.email || user?.phone
            }}</span>
          </NuxtLink>
          <button
            type="button"
            class="btn btn-ghost btn-square sm:btn-sm"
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
        class="mx-auto w-full flex-1 px-4 py-7 sm:px-9 lg:px-12 lg:py-10"
        :class="admin ? 'max-w-[1280px]' : 'max-w-[1120px]'"
      >
        <FormFeedback :error="error" class="mb-4" />
        <div
          v-if="admin && currentPath !== '/admin/verify'"
          class="mb-5 flex items-center justify-between gap-3 rounded-xl border border-primary bg-base-100 px-4 py-2.5 text-xs"
        >
          <span class="font-medium text-primary">{{
            t('ui.administration_identity_verified')
          }}</span>
          <button
            type="button"
            class="btn btn-ghost min-h-10 sm:btn-xs sm:min-h-0"
            :disabled="endingSession"
            @click="leaveManagement"
          >
            {{ t('ui.leave_administration_mode') }}
          </button>
        </div>
        <div class="reveal"><slot /></div>
      </main>
      <footer
        class="mx-auto flex w-full flex-wrap justify-between gap-3 px-4 pb-7 pt-2 text-xs text-muted sm:px-9 lg:px-12"
        :class="admin ? 'max-w-[1280px]' : 'max-w-[1120px]'"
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
.sidebar {
  position: fixed;
  z-index: 40;
  top: 0;
  left: 0;
  bottom: 0;
  display: flex;
  flex-direction: column;
  width: 252px;
  padding: 24px 18px 22px;
  overflow-y: auto;
  overscroll-behavior: contain;
  background: var(--color-base-100);
  border-right: 1px solid var(--color-base-300);
  transform: translateX(-100%);
  transition: transform 280ms var(--ease-drawer);
}
.sidebar-open {
  transform: translateX(0);
}
@media (width < 1024px) {
  /* 窗口缩窄时，正在移出视口的侧栏不应挡住表单 */
  .sidebar:not(.sidebar-open) {
    pointer-events: none;
  }
}
.nav-item {
  display: flex;
  align-items: center;
  gap: 11px;
  padding: 11px 14px;
  border-radius: 10px;
  color: var(--ui-muted);
  font-size: 13.5px;
  font-weight: 500;
  transition:
    background-color 150ms ease,
    color 150ms ease;
}
.nav-item:hover {
  background: var(--color-base-200);
  color: var(--color-base-content);
}
.nav-item.active {
  color: var(--color-primary);
  background: var(--ui-selection);
  font-weight: 640;
}
.topbar {
  position: sticky;
  top: 0;
  z-index: 20;
  flex-shrink: 0;
  height: 60px;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 0 16px;
  border-bottom: 1px solid var(--color-base-300);
  background: var(--ui-topbar);
  backdrop-filter: blur(10px);
}
@media (min-width: 1024px) {
  .sidebar {
    transform: none;
  }
  .topbar {
    height: 68px;
    padding: 0 40px;
  }
}
@media (prefers-reduced-motion: reduce) {
  .sidebar,
  .nav-item {
    transition: none;
  }
}
</style>
