<script setup lang="ts">
/** 绑定输入的验证代码 */
const code = defineModel<string>({ required: true })
/** 接收是否请求了代码、重新发送延迟（以秒为单位）、投递通知以及请求控制的状态 */
defineProps<{
  requested: boolean
  cooldown: number
  notice: string
  sending?: boolean
  disabled?: boolean
}>()
/** 请求发送验证码 */
const emit = defineEmits<{ send: [] }>()
const { t } = useLocale()
const id = useId()
const input = ref<HTMLInputElement | null>(null)
const request = ref<HTMLButtonElement | null>(null)

/** 将焦点移动到代码字段 */
function focus() {
  input.value?.focus()
}

/** 将焦点移动到请求代码的控件 */
function focusRequest() {
  request.value?.focus()
}
/** 提供在领域内移动焦点的方法 */
defineExpose({ focus, focusRequest })
</script>
<template>
  <div>
    <div class="field">
      <label :for="id">{{ t('ui.verification_code') }}</label>
      <div class="flex gap-2">
        <input
          :id="id"
          ref="input"
          v-model.trim="code"
          class="input min-w-0 flex-1"
          :placeholder="t('ui.enter_verification_code')"
          autocomplete="one-time-code"
          inputmode="numeric"
          :required="requested"
          maxlength="12"
        /><button
          ref="request"
          class="btn btn-outline h-12 border-base-300 text-xs"
          type="button"
          :disabled="disabled || cooldown > 0"
          @click="emit('send')"
        >
          <span v-if="sending" class="loading loading-spinner loading-xs" />{{
            cooldown ? t('ui.resend_in_0_seconds', { 0: cooldown }) : t('ui.get_code')
          }}
        </button>
      </div>
    </div>
    <DeliveryNotice :message="notice" />
  </div>
</template>
