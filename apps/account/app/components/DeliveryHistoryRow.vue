<script setup lang="ts">
import type { Delivery } from '@cerunite/sdk/api'
/** 兼容没有用途字段的历史记录 */
type RecordedDelivery = Delivery & { purpose?: string }
/** 接收一条投递结果及其连接器名和状态说明 */
const props = defineProps<{
  delivery: RecordedDelivery
  destinationName: string
  stateLabel: string
  busy: boolean
}>()
/** 通知列表重试选定的后台任务 */
const emit = defineEmits<{ retry: [delivery: Delivery] }>()
const { t } = useLocale()
const kindLabels: Record<string, string> = useTranslated(() => ({
  webhook: t('ui.event_notification'),
  email: t('ui.verification_email'),
  sms: t('ui.verification_sms'),
  security: t('ui.security_notice_email'),
  security_sms: t('ui.security_notice_sms'),
}))
const purposeLabels: Record<string, string> = useTranslated(() => ({
  login: t('ui.sign_in_code'),
  register: t('ui.registration_code'),
  reset: t('ui.password_reset_code'),
  contact: t('ui.contact_verification_code'),
  mini_link: t('ui.contact_verification_code'),
  reauth: t('ui.reauthentication_code'),
  verification: t('ui.verification_code'),
  test: t('ui.test_delivery'),
}))

/** 只有后台任务可以重试，用户验证码须从原页面重新申请 */
function canRetry(delivery: RecordedDelivery) {
  const purpose = delivery.purpose
  return delivery.state === 'failed' && (!purpose || purpose === 'test')
}

const resultLabels: Record<string, string> = useTranslated(() => ({
  '': t('ui.not_attempted'),
  accepted: t('ui.accepted_by_service'),
  cancelled: t('ui.cancelled'),
  timeout: t('ui.connection_timed_out'),
  address_blocked: t('ui.address_not_permitted'),
  dns: t('ui.name_resolution_failed'),
  tls: t('ui.secure_connection_failed'),
  connect: t('ui.connection_failed'),
  smtp_rejected: t('ui.mail_server_rejected_delivery'),
  provider_rejected: t('ui.provider_rejected_delivery'),
  invalid_payload: t('ui.invalid_delivery_data'),
  rejected: t('ui.delivery_rejected'),
  rate_limited: t('ui.service_rate_limit_reached'),
  http_3xx: t('ui.service_returned_a_redirect'),
  http_4xx: t('ui.service_rejected_the_request'),
  http_5xx: t('ui.service_temporarily_unavailable'),
  internal: t('ui.internal_processing_failed'),
}))
/** 返回本地化的有界投递结果 */
function resultLabel(value: string) {
  return resultLabels[value] || t('ui.unknown_result')
}

/** 报告在失败尝试后，投递是否等待再次尝试 */
function retrying(delivery: Delivery) {
  return delivery.state === 'pending' && delivery.attempts > 0
}

const purposeLabel = computed(() => purposeLabels[props.delivery.purpose ?? ''])
</script>
<template>
  <tr>
    <td>
      {{ kindLabels[delivery.kind] || delivery.kind }}
      <span v-if="purposeLabel" class="ml-1 text-sm">
        {{ purposeLabel }}
      </span>
      <p v-if="destinationName" class="muted mt-1 text-xs">
        {{ destinationName }}
      </p>
      <p class="mono mt-1 text-xs">{{ delivery.event_id }}</p>
    </td>
    <td>
      <span
        class="pill whitespace-nowrap"
        :class="{
          'pill-danger': delivery.state === 'failed',
          'pill-off': delivery.state === 'cancelled',
        }"
        >{{ stateLabel }}</span
      >
    </td>
    <td>
      {{ delivery.attempts }} / {{ resultLabel(delivery.last_result)
      }}<span v-if="delivery.last_status" class="mono ml-2 text-xs"
        >HTTP {{ delivery.last_status }}</span
      >
      <p v-if="retrying(delivery)" class="muted mt-1 text-xs">
        {{ t('ui.next_attempt_0', { 0: displayDate(delivery.next_attempt_at) }) }}
      </p>
    </td>
    <td class="whitespace-nowrap text-xs">{{ displayDate(delivery.created_at) }}</td>
    <td>
      <button
        type="button"
        v-if="canRetry(delivery)"
        class="btn btn-sm"
        :disabled="busy"
        @click="emit('retry', delivery)"
      >
        {{ t('ui.retry_delivery') }}
      </button>
      <span v-else-if="delivery.state === 'failed'" class="muted text-xs">
        {{ t('ui.request_fresh_code') }}
      </span>
    </td>
  </tr>
</template>
