<script setup lang="ts">
const { t } = useLocale()
const route = useRoute()
const verification = useReauthentication()
const { pending } = verification
const renewal = useSessionRenewal()
const proof = useReauthenticationProof(() => pending.value?.audience ?? 'account')
const { withoutPassword, secondFactor, challenge, channel, factorCode } = proof
const showRecentFields = computed(
  () =>
    !pending.value?.verified && pending.value?.reason === 'recent' && !pending.value.passkeyOnly,
)
const showAdministratorField = computed(
  () => !pending.value?.verified && pending.value?.reason === 'administrator' && secondFactor.value,
)
const modal = ref<Pick<HTMLDialogElement, 'open' | 'showModal' | 'close'>>()
const factorInput = ref<HTMLInputElement | null>(null)
const passkeyControl = ref<HTMLButtonElement | null>(null)
const leaveControl = ref<HTMLButtonElement | null>(null)
const resumeControl = ref<HTMLButtonElement | null>(null)
const error = ref(''),
  busy = ref(false)
const passkeys = passkeysSupported()

/** 描述正在等待验证的操作 */
type PendingOperation = NonNullable<typeof pending.value>
const title = computed(() => {
  if (pending.value?.reason === 'session') return t('ui.you_have_been_signed_out')
  if (pending.value?.reason === 'administrator')
    return t('ui.your_administration_session_has_expired')
  return t('ui.verify_your_identity_to_continue')
})
const explanation = computed(() => {
  const operation = pending.value

  // 按需要补做的认证和是否自动重试选择提示，让用户知道返回后要不要再次提交
  if (operation?.reason === 'session')
    return operation.replay
      ? t('ui.your_changes_on_this_page_have_been_kept_after_signing')
      : t('ui.your_changes_on_this_page_have_been_kept_after_signing_2')
  if (operation?.reason === 'administrator')
    return operation.replay
      ? t('ui.your_changes_have_been_kept_after_verifying_your_administration_access')
      : t('ui.your_changes_have_been_kept_after_verifying_your_administration_access_2')
  return operation?.replay === false
    ? t('ui.your_changes_have_been_kept_after_verifying_your_identity_return')
    : t('ui.your_changes_have_been_kept_after_verifying_your_identity_confirm')
})
const signInOffered = computed(() => {
  const operation = pending.value
  if (!operation) return false
  if (operation.reason === 'session') return true
  return operation.reason === 'recent' && withoutPassword.value && !channel.value
})
const signInLocation = computed(() =>
  loginDestination(route.query.request, pending.value?.location, false, route.query.ui_locales),
)
const passkeyRequired = computed(() => {
  const operation = pending.value
  if (!operation || operation.verified) return false
  if (operation.reason === 'administrator') return !secondFactor.value
  return operation.reason === 'session' || operation.passkeyOnly
})

watch(pending, async (operation) => {
  proof.clearSecrets()
  error.value = ''
  if (!operation) {
    modal.value?.close()
    return
  }
  await nextTick()
  if (!modal.value?.open) modal.value?.showModal()
  if (operation.reason === 'administrator' && !operation.verified) await restore(operation)
})

/** 将焦点移动到当前步骤所需的控件 */
async function focusStep() {
  await nextTick()
  const operation = pending.value
  if (!operation) return
  if (operation.verified) resumeControl.value?.focus()
  else if (operation.reason === 'administrator' && secondFactor.value) factorInput.value?.focus()
  else if (passkeyRequired.value) (passkeyControl.value ?? leaveControl.value)?.focus()
  else proof.focus()
}

/** 执行一个验证步骤，同时共享繁忙状态和失败状态 */
async function attempt(step: () => Promise<void>, clearEntries = true) {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    await step()
  } catch (failure) {
    error.value = apiErrorMessage(failure instanceof Error ? failure : ErrQueryFailed)
  } finally {
    if (clearEntries) proof.clearSecrets()
    busy.value = false
  }
  await focusStep()
}

/** 当会话证据属于同一账号时，完成验证 */
async function complete(operation: PendingOperation) {
  if (pending.value !== operation) return
  await renewal.confirm(operation.uid, operation.audience)
  if (pending.value !== operation) return
  proof.reset()
  await verification.verified(operation)
}

/** 在账号最近被验证时，恢复过期的管理员会话 */
async function restore(operation: PendingOperation) {
  await attempt(async () => {
    if (await renewal.restore()) await complete(operation)
  }, false)
}

/** 向一个没有密码的账号发送确认码 */
async function sendCode() {
  await attempt(async () => {
    await proof.sendCode()
  }, false)
}

/** 提供待执行操作所需的凭据，并报告是否提供了该凭据 */
async function prove(operation: PendingOperation, passkey: boolean) {
  if (operation.reason === 'session') return renewal.signIn(operation.uid, operation.audience)
  if (passkey || operation.passkeyOnly) return renewal.passkey(operation.audience)
  if (operation.reason === 'administrator') return renewal.elevate(factorCode.value)
  return proof.submit()
}

/** 在保留中断状态的情况下验证当前账号 */
async function verify(passkey = false) {
  const operation = pending.value
  if (!operation) return
  await attempt(async () => {
    if (await prove(operation, passkey)) await complete(operation)
  })
}

/** 取消验证，但不丢弃已编辑的表单 */
function cancel() {
  if (busy.value) return
  const ended = verification.abandon()
  if (ended) renewal.forget(ended.reason === 'session' ? 'session' : 'administrator')
}

/** 在页面切换后，离开登录页面并忘记已结束的会话 */
async function leave() {
  if (busy.value) return
  const ended = pending.value?.reason === 'session'
  await navigateTo(signInLocation.value)
  if (ended && !pending.value) renewal.forget('session')
}

const detach = verification.attach(renewal.ended)
onBeforeUnmount(() => {
  detach()
  proof.reset()
})
</script>
<template>
  <AppDialogue ref="modal" labelled-by="reauthentication-title" :blocked="busy" :dismiss="cancel">
    <form
      v-if="pending"
      class="modal-box grid gap-5"
      @submit.prevent="(showRecentFields || showAdministratorField) && verify()"
    >
      <h2 id="reauthentication-title" class="section-title">{{ title }}</h2>
      <p class="muted text-sm">{{ explanation }}</p>
      <FormFeedback :error="error" />
      <p v-if="pending.verified" role="status">
        {{ t('ui.identity_verified_the_original_action_has_not_been_repeated') }}
      </p>
      <div v-else-if="showRecentFields" class="flex min-w-0 flex-col gap-4">
        <ReauthenticationFields :proof="proof" :disabled="busy" @send="sendCode" />
      </div>
      <label v-else-if="showAdministratorField" class="field"
        >{{ t('ui.authenticator_code_recovery_code')
        }}<input
          ref="factorInput"
          v-model.trim="factorCode"
          class="input"
          autocomplete="one-time-code"
          maxlength="32"
          required
          :disabled="busy"
      /></label>
      <p v-if="!pending.verified && signInOffered" class="muted text-xs leading-relaxed">
        {{
          passkeys
            ? t('ui.without_a_passkey_go_to_the_sign_in_page_leaving')
            : t('ui.this_browser_does_not_support_passkeys_you_can_go_to')
        }}
      </p>
      <p
        v-else-if="!pending.verified && !passkeys && passkeyRequired"
        class="muted text-xs leading-relaxed"
      >
        {{ t('ui.this_action_needs_a_passkey_which_this_browser_does_not') }}
      </p>
      <div class="grid gap-2 sm:flex sm:flex-wrap sm:items-center">
        <button
          v-if="pending.verified"
          ref="resumeControl"
          type="button"
          class="btn btn-primary"
          @click="verification.resume"
        >
          {{ t('ui.continue_the_original_action') }}
        </button>
        <template v-else>
          <button
            v-if="showRecentFields || showAdministratorField"
            type="submit"
            class="btn btn-primary"
            :disabled="busy || (showRecentFields && withoutPassword && !challenge)"
          >
            {{
              showAdministratorField
                ? t('ui.verify_administration_access')
                : t('ui.verify_identity')
            }}
          </button>
          <button
            v-if="passkeys"
            ref="passkeyControl"
            type="button"
            class="btn btn-outline"
            :disabled="busy"
            @click="verify(true)"
          >
            {{
              pending.reason === 'session'
                ? t('ui.sign_in_with_a_passkey')
                : t('ui.verify_with_this_account_s_passkey')
            }}
          </button>
          <button
            v-if="signInOffered"
            ref="leaveControl"
            type="button"
            class="btn btn-outline"
            :disabled="busy"
            @click="leave"
          >
            {{ t('ui.go_to_the_sign_in_page') }}
          </button>
        </template>
        <button type="button" class="btn btn-ghost" :disabled="busy" @click="cancel()">
          {{ t('ui.cancel') }}
        </button>
      </div>
    </form>
  </AppDialogue>
</template>
