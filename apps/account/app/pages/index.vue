<script setup lang="ts">
const { t } = useLocale()
const { name: brand } = useBranding()
definePageMeta({ middleware: 'auth' })
useHead(() => ({ title: t('ui.account_overview') }))
const { user } = useAccount()
</script>
<template>
  <div>
    <PageHeading
      eyebrow="YOUR PERSONAL SPACE"
      :title="t('ui.hello_0', { 0: user?.display_name || t('ui.welcome_back') })"
      :description="t('ui.manage_all_your_connections_here')"
    />
    <div class="grid gap-6 xl:grid-cols-[1.35fr_1fr]">
      <section class="panel">
        <div class="flex items-center justify-between border-b border-base-300 px-6 py-5">
          <h2 class="section-title">{{ t('ui.profile') }}</h2>
          <NuxtLink class="btn btn-ghost btn-xs text-primary" to="/profile">
            {{ t('ui.edit_profile') }}
          </NuxtLink>
        </div>
        <div class="p-6">
          <div class="mb-7 flex items-center gap-4">
            <AccountAvatar
              :src="user?.avatar_url"
              :name="user?.display_name"
              class="h-16 w-16 text-2xl"
            />
            <div>
              <p class="font-semibold">{{ user?.display_name || t('ui.0_user', { 0: brand }) }}</p>
              <p class="mono muted mt-1 text-xs">UID {{ user?.uid }}</p>
            </div>
          </div>
          <dl class="space-y-5 text-sm">
            <div class="flex justify-between gap-4">
              <dt class="muted">{{ t('ui.email_address') }}</dt>
              <dd class="truncate">{{ user?.email || t('ui.not_linked_yet') }}</dd>
            </div>
            <div class="flex justify-between gap-4">
              <dt class="muted">{{ t('ui.phone_number_2') }}</dt>
              <dd>{{ user?.phone || t('ui.not_linked_yet') }}</dd>
            </div>
            <div class="flex justify-between gap-4">
              <dt class="muted">{{ t('ui.joined') }}</dt>
              <dd class="text-xs">{{ displayDate(user?.created_at) }}</dd>
            </div>
          </dl>
          <NuxtLink
            class="mt-6 inline-block text-sm text-primary hover:underline"
            to="/profile#contacts"
          >
            {{ t('ui.update_email_or_phone') }}
          </NuxtLink>
        </div>
      </section>
      <section class="panel flex flex-col p-6">
        <div class="mb-5 flex items-center gap-3">
          <span class="grid h-10 w-10 place-items-center rounded-xl bg-base-200 text-primary"
            ><AppIcon name="shield"
          /></span>
          <h2 class="section-title">{{ t('ui.extra_peace_of_mind') }}</h2>
        </div>
        <div class="flex-1">
          <div class="mb-5 flex items-center justify-between text-sm">
            <span>{{ t('ui.two_step_verification') }}</span
            ><span class="pill" :class="!user?.totp_enabled && 'pill-off'">{{
              user?.totp_enabled ? t('ui.on') : t('ui.off')
            }}</span>
          </div>
          <p class="muted text-xs leading-[1.9]">
            {{
              user?.totp_enabled
                ? t('ui.your_account_is_protected_with_two_step_verification_keep_recovery')
                : t('ui.enable_two_step_verification_for_extra_protection_even_if_your')
            }}
          </p>
        </div>
        <NuxtLink
          to="/security"
          class="btn btn-outline mt-6 w-full border-base-300 text-xs text-primary"
          >{{ t('ui.manage_security_settings') }}<AppIcon name="arrow" :size="15"
        /></NuxtLink>
      </section>
    </div>
    <div class="mt-6 grid gap-4 sm:grid-cols-2">
      <NuxtLink
        v-for="item in [
          {
            to: '/devices',
            icon: 'devices',
            title: t('ui.devices'),
            description: t('ui.view_and_manage_signed_in_devices'),
          },
          {
            to: '/apps',
            icon: 'grid',
            title: t('ui.account_connections'),
            description: t('ui.manage_platform_identities_and_app_authorisations'),
          },
        ]"
        :key="item.to"
        :to="item.to"
        class="panel flex items-center gap-4 p-5 transition hover:border-primary/50"
        ><span class="grid h-11 w-11 place-items-center rounded-xl bg-base-200 text-muted"
          ><AppIcon :name="item.icon"
        /></span>
        <div>
          <h3 class="text-sm font-semibold">{{ item.title }}</h3>
          <p class="muted mt-1 text-xs">{{ item.description }}</p>
        </div>
        <AppIcon name="arrow" class="ml-auto text-muted" :size="17"
      /></NuxtLink>
    </div>
  </div>
</template>
