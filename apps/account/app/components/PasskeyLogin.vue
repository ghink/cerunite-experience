<!-- Lucian UX/UI Prompt #407 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#407 -->
<script setup lang="ts">
import type { PasskeyInput } from '@cerunite/sdk/api'
/** 接收已接受的通行密钥的延续 */
const props = defineProps<{ complete: AuthenticationContinuation }>()
const { t } = useLocale()
const sdk = useCeruniteAPI('account')
const { binding } = useAuthenticationContext()

// 通行密钥弹窗也占用当前认证步骤，等待用户处理时防止其他登录方式重复提交
const { busy, working, error, run } = useAuthenticationStep()
const supported = passkeysSupported()
const guard = useAttemptGuard(() => binding.value, clearOutcome)
const clipId = `u407c-${useId()}`
const gradId = `u407g-${useId()}`
let conditional: { prompting: boolean } | undefined

/** 清除之前的尝试结果 */
function clearOutcome() {
  cancelAutofill()
  error.value = ''
}

/** 在保留正常身份验证功能的同时，取消条件提示 */
function cancelAutofill() {
  const request = conditional
  conditional = undefined
  if (request?.prompting) cancelPasskeyPrompt()
}
watch(
  busy,
  (active) => {
    if (active) cancelAutofill()
  },
  { flush: 'sync' },
)

/** 完成通行密钥质询，并仅在请求有效时继续 */
async function finish(body: PasskeyInput, current: () => boolean) {
  const result = await sdk.call('postAuthPasskeyFinish', { body })
  if (current()) await props.complete(result)
}

/** 提供通行密钥自动填充功能，同时不阻止手动登录 */
async function offerAutofill() {
  if (!supported || busy.value) return
  const request = { prompting: false }
  conditional = request
  try {
    if (!(await passkeyAutofillSupported()) || conditional !== request) return
    const challenge = await sdk.call('postAuthPasskeyBegin')
    if (conditional !== request) return
    request.prompting = true
    const body = await passkeyAssertion(challenge, true)
    if (!body || conditional !== request) return
    conditional = undefined
    await run(() => guard.attempt((current) => finish(body, current)))
  } catch {
    // 背景发现时，明确的登录控制仍然可用
  } finally {
    if (conditional === request) conditional = undefined
  }
}
onMounted(offerAutofill)

/** 使用浏览器提供的通行密钥登录，并继续流程 */
async function authenticate() {
  cancelAutofill()
  await run(() =>
    guard.attempt(async (current) => {
      const challenge = await sdk.call('postAuthPasskeyBegin')
      if (!current()) return
      const body = await passkeyAssertion(challenge)
      if (!body || !current()) return
      await finish(body, current)
    }),
  )
}
</script>
<template>
  <div v-if="supported" class="ux">
    <div class="my-5 flex items-center gap-4 text-xs text-muted">
      <div class="h-px flex-1 bg-base-300" />
      {{ t('ui.or_use_a_passkey') }}
      <div class="h-px flex-1 bg-base-300" />
    </div>
    <div class="u407" :class="{ 'is-scan': working }">
      <button
        type="button"
        class="u407-b"
        :disabled="busy"
        :aria-busy="working || undefined"
        @click="authenticate"
      >
        <span class="u407-content">
          <svg class="u407-fp" viewBox="0 0 64 64" aria-hidden="true">
            <defs>
              <clipPath :id="clipId">
                <rect class="cr" x="0" y="0" width="64" height="66" />
              </clipPath>
              <linearGradient :id="gradId" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stop-opacity="0" />
                <stop offset="1" stop-opacity=".28" />
              </linearGradient>
            </defs>
            <g class="bs">
              <path
                style="--i: 0"
                pathLength="1"
                d="M28 37v-6a4 4 0 0 1 8 0v3.5c0 3-.6 5.8-1.8 8.3"
              />
              <path
                style="--i: 1"
                pathLength="1"
                d="M22 46V31a10 10 0 0 1 20 0v2.5c0 5.6-1.1 10.6-3.2 15"
              />
              <path style="--i: 2" pathLength="1" d="M16 41V31a16 16 0 0 1 32 0v1.5" />
              <path style="--i: 3" pathLength="1" d="M47.8 38.5c-.4 4.6-1.5 8.8-3.2 12.6" />
              <path style="--i: 4" pathLength="1" d="M10 36v-5a22 22 0 0 1 36.6-16.4" />
              <path style="--i: 5" pathLength="1" d="M51.2 20.4A22 22 0 0 1 54 31v5" />
            </g>
            <g class="ac" :clip-path="`url(#${clipId})`">
              <path
                style="--i: 0"
                pathLength="1"
                d="M28 37v-6a4 4 0 0 1 8 0v3.5c0 3-.6 5.8-1.8 8.3"
              />
              <path
                style="--i: 1"
                pathLength="1"
                d="M22 46V31a10 10 0 0 1 20 0v2.5c0 5.6-1.1 10.6-3.2 15"
              />
              <path style="--i: 2" pathLength="1" d="M16 41V31a16 16 0 0 1 32 0v1.5" />
              <path style="--i: 3" pathLength="1" d="M47.8 38.5c-.4 4.6-1.5 8.8-3.2 12.6" />
              <path style="--i: 4" pathLength="1" d="M10 36v-5a22 22 0 0 1 36.6-16.4" />
              <path style="--i: 5" pathLength="1" d="M51.2 20.4A22 22 0 0 1 54 31v5" />
            </g>
            <g class="sl">
              <rect x="4" y="-14" width="56" height="14" :fill="`url(#${gradId})`" />
              <rect x="4" y="-1" width="56" height="2" rx="1" />
            </g>
          </svg>
          <span class="u407-t">{{ t('ui.sign_in_with_a_passkey') }}</span>
        </span>
      </button>
    </div>
    <p class="muted mt-2.5 text-center text-xs">
      {{ t('ui.sign_in_securely_with_fingerprint_face_or_device_unlock') }}
    </p>
    <FormFeedback :error="error" class="mt-3" />
  </div>
</template>
<style scoped>
.u407 {
  position: relative;
  width: 100%;
  min-height: 50px;
  display: grid;
  place-items: center;
}
.u407-b {
  position: relative;
  display: grid;
  place-items: center;
  width: 100%;
  min-height: 50px;
  padding: 10px 16px;
  border: 1px solid var(--ux-line-2);
  border-radius: 14px;
  background: var(--ux-surface-2);
  color: var(--ux-ink);
  font-size: 14.5px;
  font-weight: 600;
  transition:
    border-color 0.2s var(--ease-out),
    background-color 0.2s var(--ease-out),
    box-shadow 0.2s var(--ease-out),
    transform 0.16s var(--ease-out);
}
.u407:not(.is-scan) .u407-b:hover:not(:disabled) {
  background: var(--ux-surface-3);
}
.u407:not(.is-scan) .u407-b:active:not(:disabled) {
  transform: scale(0.97);
}
.u407-content {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
}
.u407-t {
  text-align: center;
}
.u407-fp {
  width: 24px;
  height: 24px;
  flex-shrink: 0;
  overflow: visible;
  transition: transform 0.28s var(--ease-out);
}
.u407-fp path {
  fill: none;
  stroke: currentColor;
  stroke-width: 3.2;
  stroke-linecap: round;
  stroke-dasharray: 1;
}
.u407-fp .ac path {
  stroke: var(--ux-accent);
}
.u407-fp .cr {
  transform: translateY(-66px);
}
.u407-fp .sl {
  opacity: 0;
}
.u407-fp .sl rect:last-child {
  fill: var(--ux-accent);
}
.u407-fp stop {
  stop-color: var(--ux-accent);
}
.u407.is-scan .u407-b {
  border-color: var(--ux-accent);
  background: var(--ux-surface);
  color: var(--ux-accent);
  box-shadow: 0 0 0 4px var(--ux-accent-soft);
  cursor: default;
}
.u407.is-scan .u407-fp {
  transform: scale(1.08);
}
.u407.is-scan .u407-fp path {
  stroke-width: 2.8;
  animation: u407-draw 0.55s var(--ux-ease) backwards;
  animation-delay: calc(0.12s + var(--i) * 65ms);
}
.u407.is-scan .u407-fp .cr {
  animation: u407-sweep 1.2s cubic-bezier(0.45, 0, 0.4, 1) 0.5s infinite;
}
.u407.is-scan .u407-fp .sl {
  animation: u407-line 1.2s cubic-bezier(0.45, 0, 0.4, 1) 0.5s infinite;
}
@keyframes u407-draw {
  from {
    stroke-dashoffset: 1;
  }
}
@keyframes u407-sweep {
  to {
    transform: translateY(0);
  }
}
@keyframes u407-line {
  0% {
    opacity: 0;
    transform: translateY(2px);
  }
  15%,
  85% {
    opacity: 1;
  }
  100% {
    opacity: 0;
    transform: translateY(56px);
  }
}
@media (forced-colors: active) {
  .u407-b {
    border-color: ButtonText;
  }
  .u407.is-scan .u407-b {
    border-color: Highlight;
    outline: 2px solid Highlight;
  }
}
@media (prefers-reduced-motion: reduce) {
  .u407-b,
  .u407-fp {
    transition: none;
  }
  .u407:not(.is-scan) .u407-b:active:not(:disabled),
  .u407.is-scan .u407-fp {
    transform: none;
  }
  .u407.is-scan .u407-fp path,
  .u407.is-scan .u407-fp .cr,
  .u407.is-scan .u407-fp .sl {
    animation: none;
  }
}
</style>
