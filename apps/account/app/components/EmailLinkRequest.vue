<!-- Lucian UX/UI Prompt #064 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#064 -->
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
const ringTotal = ref(60)
watch(wait, (remaining, previous) => {
  if (remaining <= 0) {
    ringTotal.value = 60
    return
  }
  if (previous <= 0 || remaining > ringTotal.value) {
    ringTotal.value = remaining
  }
})
const ringProgress = computed(() =>
  wait.value > 0 ? Math.max(0, Math.min(1, 1 - wait.value / Math.max(1, ringTotal.value))) : 1,
)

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
  ringTotal.value = 60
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
      ringTotal.value = 60
      resend.start(60)
    }),
  )
}
</script>
<template>
  <div class="ux u064-inline mt-3">
    <div :class="sent ? 'u064-card mb-3 rounded-2xl border border-base-300 bg-base-200 p-4' : ''">
      <div class="flex items-start gap-3.5">
        <span v-if="sent" class="u064-env-icon" aria-hidden="true">
          <AppIcon name="mail" :size="20" />
          <span class="u064-env-check">
            <AppIcon name="check" :size="11" />
          </span>
        </span>
        <div class="min-w-0 flex-1">
          <p v-if="sent" class="text-sm font-semibold text-base-content" translate="no">
            {{ identifier }}
          </p>
          <DeliveryNotice :message="notice" />
        </div>
      </div>
    </div>
    <button
      type="button"
      class="btn btn-ghost min-h-11 w-full gap-2 text-sm tabular-nums"
      :class="wait > 0 ? 'cursor-not-allowed opacity-60 active:scale-100' : ''"
      :disabled="busy"
      :aria-disabled="wait > 0 ? true : undefined"
      @click="send"
    >
      <span v-if="working" class="loading loading-spinner loading-xs" />
      <svg
        v-else-if="wait > 0"
        class="u064-ring"
        viewBox="0 0 20 20"
        aria-hidden="true"
        :style="{ '--p': ringProgress }"
      >
        <circle class="t" cx="10" cy="10" r="8" />
        <circle class="p" cx="10" cy="10" r="8" pathLength="100" />
      </svg>
      <AppIcon v-else name="mail" :size="16" />
      <span>{{ label }}</span>
    </button>
    <FormFeedback :error="error" class="mt-3" />
  </div>
</template>
<style scoped>
.u064-env-icon {
  position: relative;
  display: grid;
  place-items: center;
  width: 40px;
  height: 40px;
  flex-shrink: 0;
  border-radius: 12px;
  background: var(--ui-selection);
  color: var(--color-primary);
}
.u064-env-check {
  position: absolute;
  right: -4px;
  top: -4px;
  width: 18px;
  height: 18px;
  border-radius: 999px;
  display: grid;
  place-items: center;
  background: var(--color-success);
  color: var(--color-success-content);
  box-shadow: 0 0 0 2px var(--color-base-200);
}
.u064-ring {
  width: 18px;
  height: 18px;
  transform: rotate(-90deg);
}
.u064-ring circle {
  fill: none;
  stroke-width: 2.4;
}
.u064-ring .t {
  stroke: var(--color-base-300);
}
.u064-ring .p {
  stroke: var(--color-primary);
  stroke-dasharray: 100;
  stroke-dashoffset: calc(100 - var(--p, 0) * 100);
  stroke-linecap: round;
  transition: stroke-dashoffset 0.35s linear;
}
@media (prefers-reduced-motion: reduce) {
  .u064-ring .p {
    transition: none;
  }
}
</style>
