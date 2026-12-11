<script setup lang="ts">
// cspell:ignore dialog
import type { Connector, ConnectorDriver, ConnectorInput, JSONValue } from '@cerunite/sdk/api'
import {
  connectorConfiguration,
  connectorValues,
  credentialsToResubmit,
  secretField,
} from '~/utils/connectorCatalogue'
/** 接收可用的驱动程序以及平台连接器是否已编辑 */
const props = defineProps<{ drivers: ConnectorDriver[]; platforms: boolean }>()
/** 报告已保存的连接器，或请求选择其他提供方 */
const emit = defineEmits<{ saved: []; reselect: [] }>()
const { t } = useLocale()
const sdk = useCeruniteAPI('admin')
const text = useConnectorText()
const { busy, error, run } = useFeedback()
const { confirm } = useConfirmation()
const modal = ref<Pick<HTMLDialogElement, 'open' | 'showModal' | 'close'> | null>(null)
const active = ref<Connector | null>(null)
const kind = ref('')
const name = ref('')
const enabled = ref(false)
const values = ref<Record<string, JSONValue>>({})
const secrets = ref<Record<string, string>>({})
const cleared = ref<Record<string, boolean>>({})
const driver = computed(() => props.drivers.find((entry) => entry.kind === kind.value))
const resubmit = computed(() => credentialsToResubmit(driver.value, active.value, values.value))
const baseline = ref('')
let generation = 0

/** 捕获可编辑的设置，但不保留输入的秘密值 */
function settings() {
  return JSON.stringify([name.value, enabled.value, values.value])
}

/** 检查关闭操作是否会丢弃设置或凭据更改 */
function changed() {
  return (
    settings() !== baseline.value ||
    Object.values(secrets.value).some(Boolean) ||
    Object.values(cleared.value).some(Boolean)
  )
}

/** 报告凭据字段是否仍存有可读取的存储值 */
function configured(key: string) {
  const stored = active.value
  return !!stored && !stored.credentials_unavailable && stored.configured_secrets.includes(key)
}

/** 从内存中移除输入的每个凭据 */
function forgetSecrets() {
  secrets.value = {}
  cleared.value = {}
}

/** 在关闭事件仍属于关闭编辑器时，清除输入的凭据 */
function clearClosedEditor() {
  if (!modal.value?.open) forgetSecrets()
}

/** 显示存储的连接器，或指定类型的新的连接器，以便编辑 */
function open(item?: Connector, selected?: string) {
  generation++
  active.value = item ?? null
  kind.value = item?.kind || selected || props.drivers[0]?.kind || ''
  name.value = item?.name || ''
  enabled.value =
    item?.enabled ?? (driver.value?.capability === 'email' || driver.value?.capability === 'sms')
  values.value = connectorValues(driver.value, item)
  baseline.value = settings()
  forgetSecrets()
  error.value = ''
  modal.value?.showModal()
}

/** 关闭编辑器并忘记输入的凭据 */
function close() {
  generation++
  modal.value?.close()
  forgetSecrets()
}

/** 保护一个开放草稿，防止因环境、背景或提供方的变更而导致取消 */
async function discard() {
  if (busy.value) return false
  const shown = generation
  if (
    changed() &&
    !(await confirm({
      title: t('ui.discard_changes'),
      message: t('ui.discard_the_unsaved_connector_settings_and_credentials'),
      action: t('ui.discard_changes'),
      danger: true,
    }))
  )
    return false
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- 在确认结果待定时，可以开始第二个操作
  if (busy.value || shown !== generation) return false
  close()
  return true
}

/** 拒绝一个空的事件订阅，或者拒绝命名目录之外事件的订阅 */
function checkEvents() {
  const field = driver.value?.fields.find((entry) => entry.type === 'events')
  if (!field) return
  const selected = values.value[field.key] as string[]
  if (!selected.length) throw ErrEventListInvalid
  if (selected.some((name) => !field.options?.includes(name))) throw ErrEventUnsupported
}

/** 在表单提交时构建连接器，包括用于设置或删除的凭据 */
function submission(): ConnectorInput {
  checkEvents()

  const credentials: Record<string, string> = {}

  // 密钥输入留空表示保留原值，只有显式选择清除的字段才在请求中传空串
  for (const [key, value] of Object.entries(secrets.value)) if (value) credentials[key] = value
  for (const [key, value] of Object.entries(cleared.value)) if (value) credentials[key] = ''
  return {
    kind: kind.value,
    name: name.value,
    enabled: enabled.value,
    revision: active.value?.revision ?? 0,
    configuration: connectorConfiguration(driver.value, values.value),
    secrets: credentials,
  }
}

/** 通过其组的操作保存连接器，并报告结果 */
async function save() {
  await run(async () => {
    const body = submission()
    const id = active.value?.id
    if (id) {
      const operation = props.platforms ? 'patchAdminPlatformsById' : 'patchAdminConnectorsById'
      await sdk.call(operation, { params: { id }, body })
    } else await sdk.call(props.platforms ? 'postAdminPlatforms' : 'postAdminConnectors', { body })
    close()
    emit('saved')
  })
}

/** 关闭编辑器并寻找另一个提供方 */
async function reselect() {
  if (await discard()) emit('reselect')
}
onBeforeUnmount(() => {
  generation++
  forgetSecrets()
})
/** 展示连接器以进行编辑 */
defineExpose({ open })
</script>
<template>
  <AppDialogue
    ref="modal"
    labelled-by="connector-editor-title"
    :blocked="busy"
    :dismiss="discard"
    @close="clearClosedEditor"
  >
    <form class="modal-box max-w-2xl space-y-5 p-6" @submit.prevent="save">
      <h2 id="connector-editor-title" class="text-xl font-semibold">
        {{ active ? t('ui.edit_connector') : t('ui.add_connector') }}
      </h2>
      <FormFeedback :error="error" />
      <div class="flex items-center gap-4 rounded-xl border border-base-300 p-4">
        <ConnectorIcon :kind="kind" />
        <div class="min-w-0 flex-1">
          <p class="font-semibold">{{ text.providerName(driver) }}</p>
          <p class="muted mt-1 text-sm">{{ text.providerDescription(kind) }}</p>
        </div>
        <button v-if="!active" type="button" class="btn btn-sm" :disabled="busy" @click="reselect">
          {{ t('ui.choose_another') }}
        </button>
      </div>
      <p v-if="active?.credentials_unavailable" class="text-sm text-error" role="status">
        {{ t('ui.the_stored_credentials_cannot_be_read_enter_every_required_credential') }}
      </p>
      <p v-if="kind === 'sms'" class="muted text-sm">{{ t('ui.sms_webhook_format_help') }}</p>
      <p v-if="driver?.capability === 'sms' && kind !== 'sms'" class="muted text-sm">
        {{ t('ui.complete_the_sms_template_settings_first') }}
        <NuxtLink class="link" to="/admin/messaging?tab=sms">{{ t('ui.sms_templates') }}</NuxtLink>
      </p>
      <label class="field"
        >{{ t('ui.name')
        }}<input
          v-model.trim="name"
          class="input"
          v-bind="codePointLimit(80)"
          required
          :disabled="busy"
      /></label>
      <template v-for="field in driver?.fields || []" :key="field.key">
        <ConnectorSecretInput
          v-if="secretField(field)"
          v-model="secrets[field.key]"
          v-model:clear="cleared[field.key]"
          :field="field"
          :configured="configured(field.key)"
          :resubmit="resubmit.includes(field.key)"
          :disabled="busy"
        />
        <ConnectorFieldInput v-else v-model="values[field.key]" :field="field" :disabled="busy" />
      </template>
      <p v-if="driver?.capability === 'captcha'" class="muted text-xs">
        {{ t('ui.add_a_human_verification_check_to_sign_in_and_code') }}
      </p>
      <p v-if="driver?.capability === 'avatar'" class="muted text-xs">
        {{ t('ui.choose_where_avatars_are_stored_existing_avatars_remain_available_after') }}
      </p>
      <p v-if="kind === 'cos'" class="muted text-xs">
        {{ t('ui.for_private_storage_enter_the_image_download_domain_linked_to') }}
      </p>
      <label class="flex items-center gap-2 text-sm"
        ><input v-model="enabled" type="checkbox" :disabled="busy" />{{ t('ui.enable_2') }}</label
      >
      <div class="flex justify-end gap-3">
        <button type="button" class="btn" :disabled="busy" @click="discard">
          {{ t('ui.cancel') }}</button
        ><button type="submit" class="btn btn-primary" :disabled="busy">{{ t('ui.save') }}</button>
      </div>
    </form>
  </AppDialogue>
</template>
