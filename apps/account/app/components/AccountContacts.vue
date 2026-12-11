<script setup lang="ts">
/** 标识用于验证联系方式的投递渠道 */
type Channel = 'email' | 'sms'
const { t } = useLocale()
const { user } = useAccount()
const { data: config } = usePublicConfig()
const route = useRoute()
const sdk = useCeruniteAPI('account')
const ending = useSessionEndingChange()
const { busy, error, success, run } = useFeedback()
const resend = useResendCooldown()
const channels = ['email', 'sms'] as const
const channel = ref<Channel>()
const identifier = ref('')
const codeField = ref<{ focus: () => void } | null>(null)
const formID = useId()
const { challenge, code, clear, issue } = useVerificationChallenge(() => ({
  identifier: identifier.value,
  channel: channel.value ?? '',
  owner: user.value?.uid ?? '',
}))

/** 读取账号当前绑定的联系方式 */
function current(kind: Channel) {
  return (kind === 'email' ? user.value?.email : user.value?.phone) || ''
}

/** 检查当前实例是否为该联系方式提供验证渠道 */
function available(kind: Channel) {
  return !!config.value?.message_delivery?.[kind].contact
}

/** 根据已有绑定区分新增与更换 */
function actionLabel(kind: Channel) {
  if (kind === 'email') return current(kind) ? t('ui.change_email') : t('ui.bind_email')
  return current(kind) ? t('ui.change_phone') : t('ui.bind_phone')
}

const canSend = computed(
  () =>
    !!channel.value &&
    available(channel.value) &&
    (channel.value === 'email'
      ? /^[^@\s]+@[^@\s]+$/.test(identifier.value)
      : /^\+[1-9]\d{6,14}$/.test(identifier.value)),
)
const contactNotice = computed(() =>
  challenge.value ? t('ui.a_code_has_been_sent_to_0', { 0: identifier.value }) : '',
)
watch(identifier, resend.clear, { flush: 'sync' })

/** 切换联系方式时清除旧验证码和反馈 */
function edit(kind?: Channel) {
  clear()
  resend.clear()
  identifier.value = ''
  channel.value = kind
  error.value = ''
  success.value = ''
}

/** 为当前账号和收件人申请验证码 */
async function sendContact() {
  if (!canSend.value || resend.remaining.value || busy.value) return
  const target = identifier.value
  const kind = channel.value
  await run(async () => {
    if (kind !== channel.value || target !== identifier.value || !canSend.value) return
    try {
      if (
        await issue(({ identifier }) =>
          sdk.call('postAccountContactCode', { body: { identifier } }),
        )
      ) {
        resend.start(60)
        codeField.value?.focus()
      }
    } catch (failure) {
      resend.follow(failure)
      throw failure
    }
  })
}

/** 提交验证码并在成功绑定后重新登录 */
async function saveContact() {
  if (!challenge.value || !code.value || busy.value) return
  const proof = { challenge_id: challenge.value, code: code.value }
  await run(async () => {
    if (challenge.value !== proof.challenge_id || code.value !== proof.code) return
    await sdk.call('postAccountContact', { body: proof })
    await ending.finish(
      t('ui.contact_updated_all_devices_have_been_signed_out_sign_in'),
      route.query.request,
    )
  })
}
</script>

<template>
  <section id="contacts" class="panel scroll-mt-6 space-y-4 p-6">
    <h2 class="section-title">{{ t('ui.contacts') }}</h2>
    <p class="muted text-sm">{{ t('ui.contact_intro') }}</p>
    <dl class="divide-y divide-base-300">
      <div
        v-for="kind in channels"
        :key="kind"
        class="flex flex-wrap items-center justify-between gap-3 py-3"
      >
        <div class="min-w-0">
          <dt class="font-semibold">
            {{ kind === 'email' ? t('ui.email_address') : t('ui.phone_number') }}
          </dt>
          <dd class="muted break-all text-sm">{{ current(kind) || t('ui.not_linked_yet') }}</dd>
        </div>
        <button
          v-if="available(kind)"
          type="button"
          class="btn btn-outline btn-sm"
          :aria-controls="formID"
          :aria-expanded="channel === kind"
          :disabled="busy"
          @click="edit(channel === kind ? undefined : kind)"
        >
          {{ actionLabel(kind) }}
        </button>
        <span v-else-if="config" class="muted text-xs">{{
          kind === 'email' ? t('ui.contact_email_unavailable') : t('ui.contact_sms_unavailable')
        }}</span>
      </div>
    </dl>
    <div :id="formID">
      <form
        v-if="channel"
        class="space-y-4 border-t border-base-300 pt-4"
        @submit.prevent="saveContact"
      >
        <h3 class="font-semibold">{{ actionLabel(channel) }}</h3>
        <label v-if="channel === 'email'" class="field"
          >{{ t('ui.email_address') }}
          <input
            v-model.trim="identifier"
            class="input"
            type="email"
            autocomplete="email"
            maxlength="254"
            required
          />
        </label>
        <IdentifierInput
          v-else
          v-model="identifier"
          :label="t('ui.phone_number')"
          autocomplete="tel"
          placeholder="+86"
        />
        <ContactCodeField
          ref="codeField"
          v-model="code"
          :requested="!!challenge"
          :cooldown="resend.remaining.value"
          :notice="contactNotice"
          :disabled="busy || !canSend"
          @send="sendContact"
        />
        <FormFeedback inline :error="error" />
        <p :id="`${formID}-consequence`" class="text-xs leading-relaxed text-warning">
          {{ t('ui.updating_your_contact_signs_out_every_device_including_this_one') }}
        </p>
        <div class="flex flex-wrap gap-2">
          <button
            type="submit"
            class="btn btn-primary"
            :disabled="busy || !challenge || !code"
            :aria-describedby="`${formID}-consequence`"
          >
            {{ t('ui.verify_and_update') }}
          </button>
          <button type="button" class="btn btn-ghost" :disabled="busy" @click="edit()">
            {{ t('ui.cancel') }}
          </button>
        </div>
      </form>
    </div>
  </section>
</template>
