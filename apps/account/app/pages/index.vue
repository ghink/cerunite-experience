<script setup lang="ts">
import type { PersonalToken } from '@cerunite/sdk/api'
const { t } = useLocale()
const { name: brand } = useBranding()
definePageMeta({ middleware: 'auth' })
useHead(() => ({ title: t('ui.account_overview') }))
const { user } = useAccount()
const sdk = useCeruniteAPI('account')
const uidStatus = ref('')
const passkeyCount = ref<number | null>(null)
const deviceCount = ref<number | null>(null)
const appCount = ref<number | null>(null)
const expiringToken = ref<PersonalToken | null>(null)

/** 复制 12 位账号 UID */
async function copyUID() {
  const uid = user.value?.uid
  if (!uid) return
  try {
    await navigator.clipboard.writeText(uid)
    uidStatus.value = t('ui.copied')
  } catch {
    uidStatus.value = t('ui.copying_failed_show_the_value_and_copy_it_by_hand')
  }
}

/** 轻量读取概览状态卡片数据，失败时静默保持兜底展示 */
async function loadOverview() {
  const [passkeys, sessions, apps, tokens] = await Promise.allSettled([
    sdk.call('getAccountPasskeys'),
    sdk.call('getAccountSessions', { query: { page: 1 } }),
    sdk.call('getAccountApps', { query: { page: 1 } }),
    sdk.call('getAccountPersonalTokens', { query: { page: 1 } }),
  ])
  if (passkeys.status === 'fulfilled') passkeyCount.value = passkeys.value.passkeys.length
  if (sessions.status === 'fulfilled') deviceCount.value = sessions.value.total
  if (apps.status === 'fulfilled') appCount.value = apps.value.total
  if (tokens.status === 'fulfilled') {
    const horizon = Date.now() + 14 * 24 * 60 * 60 * 1000
    expiringToken.value =
      tokens.value.items.find(
        (item) => item.usable && item.expires_at && new Date(item.expires_at).getTime() <= horizon,
      ) ?? null
  }
}

onMounted(() => {
  void loadOverview()
})
</script>
<template>
  <div class="space-y-6">
    <section
      class="panel flex flex-col items-start gap-4 p-5 sm:flex-row sm:items-center sm:px-6 sm:py-5"
    >
      <div class="flex min-w-0 w-full flex-1 items-center gap-4">
        <AccountAvatar
          :src="user?.avatar_url"
          :name="user?.display_name || user?.email || ''"
          class="h-14 w-14 text-xl"
        />
        <div class="min-w-0 flex-1">
          <div class="flex flex-wrap items-center gap-2">
            <h1 class="text-xl font-bold tracking-tight sm:text-2xl">
              {{ t('ui.hello_0', { 0: user?.display_name || t('ui.welcome_back') }) }}
            </h1>
            <span class="pill" :class="!user?.totp_enabled && 'pill-off'">
              {{
                user?.totp_enabled
                  ? t('ui.two_step_verification_enabled_badge')
                  : t('ui.two_step_verification_off_badge')
              }}
            </span>
          </div>
          <div
            class="muted mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs sm:text-sm"
          >
            <span v-if="user?.email" class="truncate" translate="no">{{ user.email }}</span>
            <span v-else-if="user?.phone" translate="no">{{ user.phone }}</span>
            <span v-else>{{ t('ui.0_user', { 0: brand }) }}</span>
            <span class="hidden sm:inline" aria-hidden="true">·</span>
            <span class="inline-flex items-center gap-2">
              <span class="mono" translate="no">UID {{ user?.uid }}</span>
              <button
                v-if="user?.uid"
                type="button"
                class="btn btn-outline btn-xs h-6 min-h-6 px-2 text-[11px]"
                @click="copyUID"
              >
                {{ t('ui.copy') }}
              </button>
              <span v-if="uidStatus" role="status" class="text-xs text-primary">{{
                uidStatus
              }}</span>
            </span>
          </div>
        </div>
      </div>
      <NuxtLink class="btn btn-outline btn-sm w-full sm:w-auto" to="/profile">
        {{ t('ui.edit_profile') }}
        <AppIcon name="arrow" :size="14" />
      </NuxtLink>
    </section>

    <div
      v-if="expiringToken"
      class="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-warning/35 bg-warning-soft px-5 py-3.5 text-sm"
    >
      <div class="flex min-w-0 items-center gap-2.5">
        <AppIcon name="clock" :size="17" class="shrink-0 text-warning" />
        <p class="min-w-0 text-xs leading-relaxed text-base-content sm:text-sm">
          {{
            t('ui.overview_token_expiring_notice', {
              0: expiringToken.name,
              1: displayDate(expiringToken.expires_at),
            })
          }}
        </p>
      </div>
      <NuxtLink to="/tokens" class="btn btn-outline btn-xs shrink-0 bg-base-100">
        {{ t('ui.personal_access_tokens') }}
      </NuxtLink>
    </div>

    <div class="grid gap-6 lg:grid-cols-[1.25fr_1fr]">
      <section class="panel flex flex-col overflow-hidden">
        <div class="panel-head">
          <div class="flex items-center gap-2.5">
            <span class="grid h-9 w-9 place-items-center rounded-xl bg-base-200 text-primary">
              <AppIcon name="shield" :size="19" />
            </span>
            <h2 class="section-title">{{ t('ui.security_overview_title') }}</h2>
          </div>
          <NuxtLink to="/security" class="text-xs font-semibold text-primary hover:underline">
            {{ t('ui.manage_security_settings') }}
          </NuxtLink>
        </div>
        <dl class="row-list flex-1 text-sm">
          <div class="row-item">
            <dt class="muted">{{ t('ui.two_step_verification') }}</dt>
            <dd>
              <span class="pill" :class="!user?.totp_enabled && 'pill-off'">
                {{ user?.totp_enabled ? t('ui.on') : t('ui.off') }}
              </span>
            </dd>
          </div>
          <div class="row-item">
            <dt class="muted">{{ t('ui.passkeys') }}</dt>
            <dd class="tabular-nums font-medium">
              {{
                passkeyCount === null
                  ? '—'
                  : passkeyCount > 0
                    ? t('ui.passkey_count_label', { 0: passkeyCount })
                    : t('ui.not_set_yet')
              }}
            </dd>
          </div>
          <div class="row-item">
            <dt class="muted">{{ t('ui.email_address') }}</dt>
            <dd class="truncate font-medium" translate="no">
              {{ user?.email || t('ui.not_linked_yet') }}
            </dd>
          </div>
          <div class="row-item">
            <dt class="muted">{{ t('ui.phone_number_2') }}</dt>
            <dd class="mono font-medium" translate="no">
              {{ user?.phone || t('ui.not_linked_yet') }}
            </dd>
          </div>
        </dl>
      </section>

      <div class="grid gap-5">
        <NuxtLink
          to="/devices"
          class="panel flex items-center gap-4 p-5 transition hover:border-primary/45"
        >
          <span
            class="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-base-200 text-primary"
          >
            <AppIcon name="devices" :size="20" />
          </span>
          <div class="min-w-0 flex-1">
            <div class="flex items-center gap-2">
              <h2 class="text-sm font-semibold">{{ t('ui.devices') }}</h2>
              <span v-if="deviceCount !== null" class="pill-muted mono">{{ deviceCount }}</span>
            </div>
            <p class="muted mt-1 text-xs leading-relaxed">
              {{ t('ui.view_and_manage_signed_in_devices') }}
            </p>
          </div>
          <AppIcon name="chevron-right" class="shrink-0 text-muted" :size="18" />
        </NuxtLink>

        <NuxtLink
          to="/apps"
          class="panel flex items-center gap-4 p-5 transition hover:border-primary/45"
        >
          <span
            class="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-base-200 text-primary"
          >
            <AppIcon name="link" :size="20" />
          </span>
          <div class="min-w-0 flex-1">
            <div class="flex items-center gap-2">
              <h2 class="text-sm font-semibold">{{ t('ui.account_connections') }}</h2>
              <span v-if="appCount !== null" class="pill-muted mono">{{ appCount }}</span>
            </div>
            <p class="muted mt-1 text-xs leading-relaxed">
              {{ t('ui.manage_platform_identities_and_app_authorisations') }}
            </p>
          </div>
          <AppIcon name="chevron-right" class="shrink-0 text-muted" :size="18" />
        </NuxtLink>

        <NuxtLink
          to="/tokens"
          class="panel flex items-center gap-4 p-5 transition hover:border-primary/45"
        >
          <span
            class="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-base-200 text-muted"
          >
            <AppIcon name="key" :size="20" />
          </span>
          <div class="min-w-0 flex-1">
            <h2 class="text-sm font-semibold">{{ t('ui.personal_access_tokens') }}</h2>
            <p class="muted mt-1 text-xs leading-relaxed">
              {{ t('ui.view_active_tokens_and_recent_usage') }}
            </p>
          </div>
          <AppIcon name="chevron-right" class="shrink-0 text-muted" :size="18" />
        </NuxtLink>
      </div>
    </div>
  </div>
</template>
