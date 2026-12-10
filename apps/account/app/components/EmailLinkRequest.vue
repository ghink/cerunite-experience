<script setup lang="ts">
import type { CaptchaProof } from '@cerunite/sdk/api'
/** 接收输入的联系人信息、链接的用途以及页面的人工验证结果 */
const props = defineProps<{
  identifier: string
  purpose: 'login' | 'reset'
  captcha: (action: string) => Promise<CaptchaProof | undefined>
}>()
/** 在输入电子邮件地址之前，已请求了一个链接 */
const emit = defineEmits<{ 'missing-email': [] }>()
const { t } = useLocale()
const sdk = useCeruniteAPI('account')
const { request } = useAuthenticationContext()
const { busy, working, error, run } = useAuthenticationStep()
const resend = useResendCooldown()
const wait = resend.remaining
const sent = ref(false)

// 将本次操作绑定到当前表单或路由，输入目标改变后旧请求自动失效
const guard = useAttemptGuard(
  () => JSON.stringify([props.identifier, props.purpose, request.value]),
  forget,
)
const notice = computed(() => {
  if (!sent.value) return ''
  return props.purpose === 'reset'
    ? t('ui.if_this_email_address_can_be_used_for_this_action')
    : t('ui.if_this_email_is_eligible_a_link_will_be_sent')
})
const label = computed(() => {
  if (wait.value) return t('ui.resend_in_0_seconds', { 0: wait.value })
  if (sent.value) return t('ui.send_the_email_link_again')
  return props.purpose === 'reset' ? t('ui.email_password_reset_link') : t('ui.email_sign_in_link')
})

/** 忽略了投递，重新发送的延迟以及之前请求的结果 */
function forget() {
  sent.value = false
  resend.clear()
  error.value = ''
}

/** 请求输入地址的链接，采用限流所要求的延迟时间 */
async function deliver(current: () => boolean) {
  const captcha = await props.captcha('send_link')
  const body = {
    email: props.identifier,
    purpose: props.purpose,
    ...(captcha && { captcha }),
    request_id: request.value,
  }

  // 请求返回后先确认仍属于这一次操作，较早的响应不会更新当前页面
  if (!current()) return false
  try {
    await sdk.call('postAuthLink', { body })
  } catch (failure) {
    if (current()) resend.follow(failure)
    throw failure
  }
  return current()
}

/** 发送一封电子邮件认证链接，并启动重新发送延迟 */
async function send() {
  if (wait.value) return
  await run(() =>
    guard.attempt(async (current) => {
      if (!props.identifier.includes('@')) {
        emit('missing-email')
        throw ErrEmailRequired
      }
      if (!(await deliver(current))) return
      sent.value = true
      resend.start(60)
    }),
  )
}
</script>
<template>
  <div>
    <button
      type="button"
      class="btn btn-ghost mt-3 w-full text-sm"
      :disabled="busy"
      :aria-disabled="wait > 0 ? true : undefined"
      @click="send"
    >
      <span v-if="working" class="loading loading-spinner loading-xs" />{{ label }}
    </button>
    <DeliveryNotice :message="notice" />
    <FormFeedback :error="error" class="mt-3" />
  </div>
</template>
