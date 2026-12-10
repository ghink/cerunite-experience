<script setup lang="ts">
const { t } = useLocale()
const { name: brand } = useBranding()
definePageMeta({ middleware: 'auth' })
useHead(() => ({ title: t('ui.account_overview') }))
const { user } = useAccount()
const sdk = useCeruniteAPI('account')
const ending = useSessionEndingChange()
const { busy, error, success, run } = useFeedback()
const contactOpen = ref(false)
const identifier = ref('')

// 重发按钮和倒计时共用同一个截止时间，避免每次渲染重新开始计时
const resend = useResendCooldown()
const sending = ref(false)
const { challenge, code, issue } = useVerificationChallenge(() => ({
  identifier: identifier.value,
}))
watch(identifier, resend.clear, { flush: 'sync' })
const recipient = ref('')
const contactNotice = computed(() =>
  challenge.value && recipient.value
    ? t('ui.a_code_has_been_sent_to_0', { 0: recipient.value })
    : '',
)
/** 向新联系人发送代码，并记录收到代码的地址 */
async function sendContact() {
  if (resend.remaining.value || !identifier.value) return

  // 固定发送时的收件人，冷却提示和重发限制都要对应这次实际请求
  await run(async () => {
    let target = ''
    sending.value = true
    try {
      const delivered = await issue((snapshot) => {
        target = snapshot.identifier
        return sdk.call('postAccountContactCode', { body: snapshot })
      })
      if (delivered) {
        recipient.value = target
        resend.start(60)
      }
    } catch (failure) {
      if (identifier.value === target) resend.follow(failure)
      throw failure
    } finally {
      sending.value = false
    }
  })
}
/** 替换联系人，每个账号会话结束时都会进行此操作 */
async function saveContact() {
  await run(async () => {
    await sdk.call('postAccountContact', {
      body: { challenge_id: challenge.value, code: code.value },
    })
    contactOpen.value = false
    identifier.value = ''
    await ending.finish(t('ui.contact_updated_all_devices_have_been_signed_out_sign_in'))
  })
}
</script>
<template>
  <div>
    <PageHeading
      eyebrow="YOUR PERSONAL SPACE"
      :title="t('ui.hello_0', { 0: user?.display_name || t('ui.welcome_back') })"
      :description="t('ui.manage_all_your_connections_here')"
    />
    <FormFeedback :error="error" :success="success" class="mb-5" />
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
          <button
            type="button"
            class="mt-6 text-xs text-primary hover:underline"
            @click="contactOpen = !contactOpen"
          >
            {{ contactOpen ? t('ui.hide_contact_settings') : t('ui.update_email_or_phone') }}
          </button>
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
    <section v-if="contactOpen" class="mt-6">
      <div class="panel p-6">
        <h2 class="section-title mb-5">{{ t('ui.update_contact') }}</h2>
        <form class="field-grid grid gap-4 sm:grid-cols-2" @submit.prevent="saveContact">
          <IdentifierInput v-model="identifier" :label="t('ui.new_email_or_phone_number')" />
          <ContactCodeField
            v-model="code"
            :requested="!!challenge"
            :cooldown="resend.remaining.value"
            :notice="contactNotice"
            :sending="sending"
            :disabled="busy || !identifier"
            @send="sendContact"
          />
          <div class="space-y-3 sm:col-span-2">
            <p id="contact-consequence" class="text-xs leading-relaxed text-warning">
              {{ t('ui.updating_your_contact_signs_out_every_device_including_this_one') }}
            </p>
            <button
              type="submit"
              class="btn btn-primary"
              :disabled="busy || !challenge"
              aria-describedby="contact-consequence"
            >
              {{ t('ui.verify_and_update') }}
            </button>
          </div>
        </form>
      </div>
    </section>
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
