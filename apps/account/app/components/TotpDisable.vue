<script setup lang="ts">
const { t } = useLocale()
/** 在下次登录时接收保存的待处理授权请求 */
const props = defineProps<{ request?: string | undefined }>()
const sdk = useCeruniteAPI('account')
const ending = useSessionEndingChange()
const { busy, error, run } = useFeedback()
const entry = useOneTimeCode()
const { code, notice } = entry
const open = ref(false)
const openControl = ref<HTMLButtonElement | null>(null)

/** 显示确认表单并将焦点移动到其代码字段 */
async function show() {
  open.value = true
  await entry.focus()
}

/** 关闭确认表格并清除仅自己的代码 */
async function cancel() {
  open.value = false
  entry.clear()
  error.value = ''
  await nextTick()
  openControl.value?.focus()
}

/** 禁用两步验证，不再提交第二次验证码 */
async function disable() {
  notice.value = ''

  // 关闭双因素验证会结束现有会话，成功后引导用户重新登录并保留待处理的授权请求
  await run(
    async () => {
      await sdk.call('postAccountTotpDisable', { body: { code: code.value } })
      open.value = false
      entry.clear()
      await ending.finish(
        t('ui.two_step_verification_disabled_all_devices_have_been_signed_out'),
        props.request,
      )
    },
    '',
    entry.recovery,
  )
  if (error.value) await entry.focus()
}
</script>
<template>
  <div>
    <button
      type="button"
      v-if="!open"
      ref="openControl"
      class="btn btn-ghost mt-5 text-xs text-error"
      @click="show"
    >
      {{ t('ui.turn_off_two_step_verification') }}
    </button>
    <form v-else class="mt-5 space-y-3" @submit.prevent="disable">
      <div class="flex flex-wrap items-end gap-3">
        <label class="field"
          >{{ t('ui.authenticator_code_recovery_code')
          }}<input
            :ref="entry.input"
            v-model.trim="code"
            class="input"
            autocomplete="one-time-code"
            maxlength="32"
            aria-describedby="totp-disable-consequence"
            required /></label
        ><button type="submit" class="btn btn-error h-12" :disabled="busy">
          {{ t('ui.confirm_disabling') }}</button
        ><button type="button" class="btn btn-ghost h-12" :disabled="busy" @click="cancel">
          {{ t('ui.cancel') }}
        </button>
      </div>
      <p id="totp-disable-consequence" class="text-xs leading-relaxed text-warning">
        {{ t('ui.disabling_two_step_verification_signs_out_every_device_including_this') }}
      </p>
      <DeliveryNotice :message="notice" />
      <FormFeedback :error="error" />
    </form>
  </div>
</template>
