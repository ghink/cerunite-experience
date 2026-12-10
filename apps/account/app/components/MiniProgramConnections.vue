<script setup lang="ts">
import type { Application, MiniProgramConnection, PlatformProvider } from '@cerunite/sdk/api'
/** 接收应用、其平台、其委托的连接以及该平台的配置 */
const props = defineProps<{
  application: Application
  platform: 'wechat' | 'alipay'
  connections: MiniProgramConnection[]
  provider?: PlatformProvider | undefined
  refreshing?: boolean
  refresh: () => Promise<unknown>
}>()
const { t } = useLocale()
const { text: contentText } = useContentText()
const sdk = useCeruniteAPI('admin')
const { busy, error, success, run, mutate } = useConfirmedMutation()
const id = useId()
const editor = ref<Pick<HTMLDialogElement, 'open' | 'showModal' | 'close'> | null>(null)
const reviewer = ref<Pick<HTMLDialogElement, 'open' | 'showModal' | 'close'> | null>(null)
const appID = ref('')
const selected = ref<MiniProgramConnection | null>(null)
const confirmedAppID = ref('')
const link = ref<{ id: string; name: string; url: string; expires: string } | null>(null)
const configured = computed(() => !!props.provider?.configured)
const applicationName = computed(() =>
  contentText(props.application.name, props.application.name_i18n),
)
const canCreate = computed(
  () => configured.value && !props.application.disabled && props.connections.length === 0,
)
const platformLabel = computed(() =>
  props.platform === 'wechat' ? t('ui.wechat') : t('ui.alipay'),
)
const providerLabel = computed(() =>
  props.platform === 'wechat'
    ? t('ui.wechat_third_party_platform')
    : t('ui.alipay_third_party_platform'),
)
const statuses: Record<string, string> = useTranslated(() => ({
  pending: t('ui.awaiting_authorisation'),
  authorized: t('ui.awaiting_review'),
  active: t('ui.enabled'),
  revoked: t('ui.disconnected'),
}))

/** 报告当前配置的平台组件下是否注册了连接 */
function usable(connection: MiniProgramConnection) {
  return configured.value && props.provider?.component_app_id === connection.component_app_id
}

/** 在连接不再等待授权或链接已过期时，撤除显示的链接 */
function withdrawSpentLink() {
  const shown = link.value
  if (!shown) return
  const connection = props.connections.find((item) => item.id === shown.id)
  const awaiting = connection && ['pending', 'revoked'].includes(connection.status)
  if (!awaiting || Date.parse(shown.expires) < Date.now()) link.value = null
}
watch(() => props.connections, withdrawSpentLink)
onBeforeUnmount(() => {
  link.value = null
})

/** 打开一个空的注册表单 */
function open() {
  appID.value = ''
  error.value = ''
  editor.value?.showModal()
}

/** 注册应用程序预期的小程序 */
async function create() {
  await run(async () => {
    const body = {
      name: props.application.name,
      platform: props.platform,
      client_id: props.application.client_id,
      app_id: appID.value,
    }
    await sdk.call('postAdminMiniPrograms', { body })
    editor.value?.close()
    await props.refresh()
  }, t('ui.mini_program_registered_you_can_now_generate_a_customer_authorisation'))
}

/** 创建连接的授权链接，并在其地址验证成功后显示 */
async function authorise(connection: MiniProgramConnection) {
  await run(async () => {
    link.value = null
    const params = { id: connection.id }
    const result = await sdk.call('postAdminMiniProgramsByIdAuthorize', { params })
    const address = new URL(result.authorization_url)
    const base = useRuntimeConfig().public.apiBase
    if (!validPlatformAuthorisationLink(address, connection.platform, base))
      throw ErrPlatformLinkInvalid
    const { id: owner, name } = connection
    link.value = { id: owner, name, url: address.href, expires: result.expires_at }
    await props.refresh()
  }, t('ui.authorisation_link_generated_the_mini_program_owner_can_open_it'))
}

/** 复制显示的授权链接 */
async function copyLink() {
  const shown = link.value
  if (!shown) return
  await run(() => navigator.clipboard.writeText(shown.url), t('ui.authorisation_link_copied'))
}

/** 开启授权连接的审核 */
function review(connection: MiniProgramConnection) {
  selected.value = connection
  confirmedAppID.value = ''
  error.value = ''
  reviewer.value?.showModal()
}

/** 在输入了小程序标识符后，激活已审核的连接 */
async function activate() {
  const connection = selected.value
  if (confirmedAppID.value !== connection?.app_id) return
  await run(async () => {
    const body = { app_id: confirmedAppID.value, authority_epoch: connection.authority_epoch }
    await sdk.call('postAdminMiniProgramsByIdActivate', { params: { id: connection.id }, body })
    reviewer.value?.close()
    selected.value = null
    await props.refresh()
  }, t('ui.mini_program_connection_enabled'))
}

/** 在确认后，本地断开连接 */
function disconnect(connection: MiniProgramConnection) {
  // 这里断开本地连接，平台侧的授权需要另行取消
  return mutate(
    {
      title: t('ui.disconnect_the_mini_program'),
      message: t(
        'ui.disconnect_0_existing_account_links_remain_cancel_platform_authorisation_separately',
        { 0: connection.name },
      ),
      action: t('ui.disconnect'),
      danger: true,
    },
    async () => {
      await sdk.call('postAdminMiniProgramsByIdDisconnect', { params: { id: connection.id } })
      link.value = null
    },
    { message: t('ui.local_connection_disconnected'), refresh: props.refresh },
  )
}

/** 在确认后，移除从未获得授权的注册信息 */
function removePending(connection: MiniProgramConnection) {
  return mutate(
    {
      title: t('ui.delete_the_mini_program_registration'),
      message: t('ui.delete_the_unauthorised_registration_0_and_all_its_pending_authorisation', {
        0: connection.name,
      }),
      action: t('ui.delete_registration'),
      danger: true,
    },
    async () => {
      await sdk.call('deleteAdminMiniProgramsById', { params: { id: connection.id } })
      link.value = null
    },
    { message: t('ui.mini_program_registration_deleted'), refresh: props.refresh },
  )
}
</script>
<template>
  <div>
    <div class="mb-5 flex flex-wrap items-start justify-between gap-3">
      <div>
        <h3 class="font-semibold">{{ t('ui.mini_program_connections') }}</h3>
        <p class="muted mt-2 text-sm">
          {{ t('ui.connect_customer_wechat_or_alipay_mini_programs_for_unified_sign') }}
        </p>
      </div>
      <div class="flex gap-2">
        <button type="button" class="btn" :disabled="busy || refreshing" @click="refresh()">
          {{ t('ui.refresh') }}</button
        ><button type="button" class="btn btn-primary" :disabled="busy || !canCreate" @click="open">
          {{ t('ui.register_mini_program') }}
        </button>
      </div>
    </div>
    <FormFeedback :error="error" :success="success" class="mb-5" />
    <section class="panel mb-6 p-5">
      <h4 class="font-semibold">
        {{ providerLabel }}
        <span class="pill ml-2" :class="!configured && 'pill-off'">{{
          configured ? t('ui.configured') : t('ui.not_configured')
        }}</span>
      </h4>
      <p v-if="configured" class="mono muted mt-3 break-all text-xs">
        {{ provider?.component_app_id }}
      </p>
      <p v-else class="muted mt-3 text-sm">
        {{ t('ui.the_third_party_platform_authorisation_service_is_not_configured') }}
      </p>
    </section>
    <p class="muted mb-5 text-sm">
      {{ t('ui.register_the_mini_program_and_share_the_authorisation_link_with') }}
    </p>
    <p v-if="application.disabled" class="panel mb-5 p-5 text-sm">
      {{ t('ui.this_application_is_disabled_enable_it_before_registering_a_mini') }}
    </p>
    <section v-if="link" class="panel mb-6 p-6">
      <h4 class="section-title">{{ t('ui.customer_authorisation_link') }}</h4>
      <p class="muted my-3 text-sm">
        {{
          t('ui.0_expires_by_1_this_link_is_single_use_generating', {
            0: link.name,
            1: displayDate(link.expires),
          })
        }}
      </p>
      <input
        class="input mono mb-3 w-full"
        :value="link.url"
        readonly
        :aria-label="t('ui.customer_authorisation_link')"
      />
      <div class="flex flex-wrap gap-2">
        <a class="btn btn-primary" :href="link.url" target="_blank" rel="noopener noreferrer">{{
          t('ui.authorise_on_platform')
        }}</a
        ><button type="button" class="btn" :disabled="busy" @click="copyLink">
          {{ t('ui.copy_link') }}</button
        ><button type="button" class="btn" @click="link = null">{{ t('ui.hide') }}</button>
      </div>
      <p class="muted mt-3 text-xs">
        {{ t('ui.refresh_the_list_after_the_customer_finishes_to_review_the') }}
      </p>
    </section>
    <section class="panel overflow-hidden">
      <p v-if="!connections.length" class="empty-state">
        {{ t('ui.no_mini_programs_registered_add_one_to_invite_its_owner') }}
      </p>
      <article
        v-for="connection in connections"
        :key="connection.id"
        class="border-b border-base-300 p-6 last:border-0"
      >
        <div class="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h4 class="font-semibold">
              {{ connection.name }}
              <span class="pill ml-2" :class="connection.status !== 'active' && 'pill-off'">{{
                statuses[connection.status] || connection.status
              }}</span>
            </h4>
            <p class="muted mt-2 text-sm">{{ platformLabel }} · {{ applicationName }}</p>
            <p class="mono mt-2 break-all text-xs">AppID · {{ connection.app_id }}</p>
            <p v-if="connection.authorized_at" class="muted mt-2 text-xs">
              {{ t('ui.last_authorised_0', { 0: displayDate(connection.authorized_at) }) }}
            </p>
            <p
              v-if="connection.last_check_result === 'unavailable'"
              class="mt-2 text-xs text-warning"
            >
              {{ t('ui.platform_status_could_not_be_verified_it_will_be_checked') }}
            </p>
            <p v-if="!usable(connection)" class="mt-2 text-xs text-warning">
              {{
                t('ui.the_original_third_party_platform_configuration_is_unavailable_contact_the')
              }}
            </p>
          </div>
          <div class="flex flex-wrap gap-2">
            <button
              v-if="['pending', 'revoked'].includes(connection.status)"
              type="button"
              class="btn btn-sm"
              :disabled="busy || !usable(connection)"
              @click="authorise(connection)"
            >
              {{ t('ui.generate_authorisation_link') }}
            </button>
            <button
              v-if="connection.status === 'authorized'"
              type="button"
              class="btn btn-primary btn-sm"
              :disabled="busy || !usable(connection)"
              @click="review(connection)"
            >
              {{ t('ui.review_and_enable') }}
            </button>
            <button
              v-if="connection.authorized_at && connection.status !== 'revoked'"
              type="button"
              class="btn btn-sm text-error"
              :disabled="busy"
              @click="disconnect(connection)"
            >
              {{ t('ui.disconnect_locally') }}
            </button>
            <button
              v-if="!connection.authorized_at"
              type="button"
              class="btn btn-sm text-error"
              :disabled="busy"
              @click="removePending(connection)"
            >
              {{ t('ui.delete_registration') }}
            </button>
          </div>
        </div>
      </article>
    </section>
    <AppDialogue ref="editor" :labelled-by="`${id}-registration`" :blocked="busy">
      <form class="modal-box max-w-xl space-y-4 p-6" @submit.prevent="create">
        <h2 :id="`${id}-registration`" class="text-lg font-semibold">
          {{ t('ui.register_customer_mini_program') }}
        </h2>
        <p class="muted text-sm">{{ platformLabel }} · {{ applicationName }}</p>
        <label class="field"
          >{{ t('ui.expected_mini_program_appid')
          }}<input
            v-model="appID"
            class="input mono w-full"
            required
            maxlength="128"
            pattern="[A-Za-z0-9_-]+"
        /></label>
        <p class="muted text-xs">
          {{ t('ui.confirm_the_application_identifier_with_the_mini_program_owner_each') }}
        </p>
        <FormFeedback :error="error" />
        <div class="flex justify-end gap-2">
          <button type="button" class="btn" :disabled="busy" @click="editor?.close()">
            {{ t('ui.cancel') }}</button
          ><button type="submit" class="btn btn-primary" :disabled="busy || !configured">
            {{ t('ui.register') }}
          </button>
        </div>
      </form>
    </AppDialogue>
    <AppDialogue ref="reviewer" :labelled-by="`${id}-review`" :blocked="busy">
      <form v-if="selected" class="modal-box max-w-xl space-y-4 p-6" @submit.prevent="activate">
        <h2 :id="`${id}-review`" class="text-lg font-semibold">{{ t('ui.review_and_enable') }}</h2>
        <p class="text-sm">{{ selected.name }} · {{ platformLabel }} → {{ applicationName }}</p>
        <p class="mono break-all text-sm">{{ selected.app_id }}</p>
        <label class="field"
          >{{ t('ui.enter_the_appid_again_to_confirm')
          }}<input v-model="confirmedAppID" class="input mono w-full" required autocomplete="off"
        /></label>
        <p class="muted text-xs">
          {{ t('ui.authorisation_will_be_verified_with_the_platform_again_before_enabling') }}
        </p>
        <FormFeedback :error="error" />
        <div class="flex justify-end gap-2">
          <button type="button" class="btn" :disabled="busy" @click="reviewer?.close()">
            {{ t('ui.cancel') }}</button
          ><button
            type="submit"
            class="btn btn-primary"
            :disabled="busy || confirmedAppID !== selected.app_id"
          >
            {{ t('ui.verify_and_enable') }}
          </button>
        </div>
      </form>
    </AppDialogue>
  </div>
</template>
