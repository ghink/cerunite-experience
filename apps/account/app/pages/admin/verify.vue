<script setup lang="ts">
const { t } = useLocale()
definePageMeta({ middleware: 'admin' })
useHead(() => ({ title: t('ui.verify_administration_access') }))
const { user } = useAccount()
const { completion, finish, resume, clear } = useAuthenticationCompletion('admin')
const sdk = useCeruniteAPI('account')
const route = useRoute()
const code = ref('')
const passkeys = passkeysSupported()
const { busy, error, run } = useFeedback()

/** 验证输入的二次验证代码 */
async function verify() {
  if (completion.value) return
  const next = route.query.next
  await run(async () => {
    await sdk.call('postAdminAuthTotp', { body: { code: code.value } })
    code.value = ''
    await finish(undefined, next)
  })
}

/** 使用当前账号的通行密钥进行验证，除非浏览器提示被关闭 */
async function passkey() {
  if (completion.value) return
  const next = route.query.next
  await run(async () => {
    const body = await passkeyAssertion(await sdk.call('postAdminAuthPasskeyBegin'))
    if (!body) return
    await sdk.call('postAdminAuthPasskeyFinish', { body })
    await finish(undefined, next)
  })
}
</script>
<template>
  <div class="mx-auto max-w-xl">
    <PageHeading
      eyebrow="ADMINISTRATION"
      :title="t('ui.verify_administration_access')"
      :description="t('ui.complete_two_step_verification_to_manage_users_and_applications_your')"
    />
    <section class="panel space-y-6 p-7">
      <p class="text-sm">
        {{ t('ui.current_account_0', { 0: user?.display_name }) }}
        <span class="muted">{{ user?.email || user?.phone }}</span>
      </p>
      <FormFeedback :error="completion?.error || error" />
      <form v-if="completion" class="space-y-4" @submit.prevent="resume">
        <StepSubmit
          :label="t(completion.busy ? 'ui.loading' : 'ui.try_again')"
          :working="completion.busy"
          :disabled="completion.busy"
        />
        <button v-if="completion.error" type="button" class="btn btn-ghost w-full" @click="clear">
          {{ t('ui.verify_again_to_continue') }}
        </button>
      </form>
      <form v-else-if="user?.totp_enabled" class="space-y-4" @submit.prevent="verify">
        <label class="field"
          >{{ t('ui.authenticator_code_recovery_code')
          }}<input
            v-model.trim="code"
            class="input"
            autocomplete="one-time-code"
            required
            maxlength="32"
            :placeholder="t('ui.enter_the_code_from_your_authenticator')"
        /></label>
        <button type="submit" class="btn btn-primary w-full" :disabled="busy">
          {{ t('ui.verify_and_enter_administration') }}
        </button>
      </form>
      <button
        type="button"
        v-if="!completion && passkeys"
        class="btn btn-outline w-full"
        :disabled="busy"
        @click="passkey"
      >
        <AppIcon name="fingerprint" />{{ t('ui.verify_with_this_account_s_passkey') }}
      </button>
      <p v-else-if="!completion && !user?.totp_enabled" class="muted text-sm">
        {{ t('ui.this_browser_does_not_support_passkeys_use_a_browser_that') }}
      </p>
      <NuxtLink to="/" class="block text-center text-sm text-primary">{{
        t('ui.back_to_my_account')
      }}</NuxtLink>
    </section>
  </div>
</template>
