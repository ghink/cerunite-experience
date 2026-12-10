<script setup lang="ts">
import { ApiError, type Application, type DirectMiniProgramInput } from '@cerunite/sdk/api'
import {
  applicationDraft,
  applicationInput,
  applicationPatch,
  applicationSection,
  applicationSections,
  changesAuthority,
  mergeApplicationSet,
  miniProgramPlatform,
  type ApplicationSection,
} from '~/utils/applicationForm'
/** 接收要编辑的应用；当该应用不存在时，会创建一个新的应用 */
const props = defineProps<{ clientId?: string }>()
const { t } = useLocale()
const sdk = useCeruniteAPI('admin')
const resources = useResourceReads()
const { confirm } = useConfirmation()
const { busy, error, success, run } = useFeedback()
const { text: contentText } = useContentText()
const applicationTypes = useApplicationTypes()
const client = ref<Application | null>(null)
const outdated = ref(false)
const activeID = ref('')
const creating = computed(() => !props.clientId && !activeID.value)
const selectedTab = useRouteTab(applicationSections, 'settings')

// 记住打开详情前的列表位置，返回时恢复筛选和分页
const { address: registry } = useListReturn('/admin/clients')
const draft = ref(applicationDraft())
const messagingEditor = ref<{ parameters: ParameterDrafts } | null>(null)
const miniEditor = ref<{ dirty: boolean } | null>(null)
const miniMethod = ref<'direct' | 'delegated'>('direct')
const miniCredentials = ref<DirectMiniProgramInput>({ platform: 'wechat', app_id: '' })
const miniPlatform = computed(() => miniProgramPlatform(draft.value.application_type))
const savedMiniPlatform = computed(() => miniProgramPlatform(client.value?.application_type))
const typeLabels = computed(() =>
  Object.fromEntries(applicationTypes.value.map((type) => [type.id, type.label])),
)

// 在确认之前，保留已颁发的密钥，然后打开创建的应用程序
const delivery = useOneTimeCredential()
const { secret, pending: secretPending } = delivery
const secretClient = ref('')
const createdDestination = ref('')

/** 清除未保存的小程序凭据 */
function clearMiniCredentials() {
  miniCredentials.value = { platform: miniPlatform.value || 'wechat', app_id: '' }
}
watch(miniMethod, clearMiniCredentials)
onBeforeUnmount(clearMiniCredentials)

/** 应用与应用程序类别相关的客户端类型和默认凭证 */
function followCategory(type: string) {
  clearMiniCredentials()
  draft.value.kind = type === 'traditional_web' ? 'confidential' : 'public'
  if (creating.value) draft.value.allow_without_pkce = type === 'traditional_web'
}
watch(() => draft.value.application_type, followCategory)

// 将提交的设置与上次保存的应用进行比对
const submission = computed(() => ({
  ...(creating.value && miniPlatform.value && miniMethod.value === 'direct'
    ? { mini_program: miniCredentials.value }
    : {}),
  ...applicationInput(draft.value),
}))
const formDraft = useFormDraft(() => ({
  input: submission.value,
  parameters: messagingEditor.value?.parameters ?? null,
}))
const revokesTokens = computed(() => {
  const saved = formDraft.saved()?.input
  return !!saved && changesAuthority(applicationPatch(saved, submission.value))
})
watch(messagingEditor, () => nextTick(formDraft.reset))

// 离开编辑页前检查草稿，存在未保存改动时交给用户决定
useUnsavedChangesGuard(() => formDraft.dirty.value)

/** 显示存储的应用，或者一个空的应用，作为保存的基准 */
function open(application?: Application) {
  draft.value = applicationDraft(application)
  activeID.value = application?.client_id || ''
  void nextTick(formDraft.reset)
}

/** 加载由路由指定的应用 */
async function load() {
  if (props.clientId) {
    client.value = await sdk.call('getAdminClientsById', { params: { id: props.clientId } })
    open(client.value)
  } else open()
  keepOfferedSection()
}
onMounted(() => run(load))

/** 打开包含被拒绝设置的章节 */
function revealValidation(field: string) {
  selectedTab.value = applicationSection(field)
}

// 把表单控件与服务端字段路径关联，使提交错误能定位到对应输入项
const validation = useConfigurationValidation(
  () => JSON.stringify(formDraft.capture()),
  revealValidation,
)

/** 在类别变更之前进行询问，以丢弃未保存的小程序凭据 */
async function keepsMiniProgram() {
  if (!miniEditor.value?.dirty || savedMiniPlatform.value === miniPlatform.value) return true
  return confirm({
    title: t('ui.change_the_application_type'),
    message: t('ui.the_mini_program_credentials_are_not_saved_yet_changing_the'),
    action: t('ui.discard_credential_changes_and_save'),
    danger: true,
  })
}

/** 在策略变更前询问，撤销已向该应用颁发的令牌 */
function acceptsRevocation() {
  if (creating.value || !revokesTokens.value) return true
  return confirm({
    title: t('ui.save_sign_in_and_token_policy'),
    message: t('ui.these_sign_in_or_token_policy_changes_require_users_to'),
    action: t('ui.save_and_revoke_issued_tokens'),
    danger: true,
  })
}

/** 将用户提交的设置作为请求，并应用了编辑过的短信参数 */
function request(captured: ReturnType<typeof formDraft.capture>) {
  const { input, parameters } = captured
  if (!parameters) return input
  const prefix = 'messaging.sms_templates'
  const templates = templatesWithParameters(input.messaging.sms_templates, parameters, prefix)
  return { ...input, messaging: { ...input.messaging, sms_templates: templates } }
}

/** 选择与保存的应用不同的请求设置 */
function changes(input: ReturnType<typeof request>) {
  const saved = formDraft.saved()
  return applicationPatch(saved ? request(saved) : {}, input)
}

/** 标记一个过期的应用草稿以供审查，同时保留其输入数据 */
function observeConflict(failure: unknown): never {
  if (failure instanceof ApiError && failure.errorCode === 'application_changed')
    outdated.value = true
  throw failure
}

/** 将独立编辑的字段和设置成员合并到最新的应用中 */
async function rebase() {
  const latest = await sdk.call('getAdminClientsById', { params: { id: activeID.value } })
  const baseline = formDraft.saved()
  if (!baseline) return
  const saved = request(baseline)
  const edited = request(formDraft.capture())
  const stored = applicationInput(applicationDraft(latest))

  // 把本地改动与最新版本逐字段合并，单独保留双方都修改过的字段
  const { merged, contested } = rebaseDraft(saved, edited, stored, { nested: true })
  const sets = ['redirect_uris', 'post_logout_redirect_uris', 'allowed_scopes'] as const
  for (const key of sets) merged[key] = mergeApplicationSet(saved[key], edited[key], stored[key])

  // 保留远程版本作为下一次显式保存的基准
  const parameters = messagingEditor.value ? parameterDrafts(stored.messaging.sms_templates) : null
  formDraft.rebase({ input: stored, parameters }, () => {
    client.value = latest
    draft.value = applicationDraft({ ...latest, ...merged })
  })
  outdated.value = false
  const count = contested.filter((field) => !sets.some((key) => key === field)).length
  success.value = count
    ? t('ui.the_latest_settings_are_loaded_and_your_changes_are_kept', { 0: count })
    : t('ui.the_latest_settings_are_loaded_and_your_changes_are_kept_2')
}

/** 采用一个已保存的应用，并在没有其他事情等待管理员时打开它 */
async function adopt(saved: Application & { client_secret?: string }, unchanged: boolean) {
  const created = !activeID.value
  if (saved.client_secret && delivery.accept(saved.client_secret))
    secretClient.value = saved.client_id
  client.value = saved
  activeID.value = saved.client_id
  if (created) clearMiniCredentials()
  if (props.clientId || !unchanged) return

  // 在确认了秘密信息后，保留保存的应用程序的创建页面
  await nextTick()
  const destination = `/admin/clients/${saved.client_id}${savedMiniPlatform.value ? '?tab=mini' : ''}`
  if (secret.value) createdDestination.value = destination
  else await navigateTo(destination, { replace: true })
}

/** 验证并保存应用，同时保留在请求过程中输入的输入数据 */
async function save() {
  if (outdated.value) return
  if (!creating.value && !formDraft.dirty.value) return
  if (!(await keepsMiniProgram())) return
  await run(() =>
    validation.execute(async () => {
      // 保存这次提交的草稿副本，以便在请求返回后辨认用户随后输入的改动
      const submitted = formDraft.capture()
      const input = request(submitted)
      const body = changes(input)
      if (activeID.value && !Object.keys(body).length) {
        formDraft.accept(submitted, () => undefined)
        return
      }
      if (!(await acceptsRevocation())) return

      // 在将捕获的设置作为保存的基线之前，请提交这些设置
      const saved = await (client.value
        ? sdk
            .call('patchAdminClientsById', {
              params: { id: client.value.client_id },
              body: { ...body, expected_revision: client.value.revision },
            })
            .catch(observeConflict)
        : sdk.call('postAdminClients', { body: input }))

      // 使相关资源的读取缓存失效，下次打开时重新加载修改后的数据
      resources.invalidate('applications')
      resources.invalidate(`mini-programs:${saved.client_id}`)
      const unchanged = formDraft.accept(submitted, () => {
        draft.value = applicationDraft(saved)
        void nextTick(formDraft.reset)
      })
      await adopt(saved, unchanged)
      success.value = t('ui.application_settings_saved')
    }),
  )
}

/** 确认存储的密钥，并打开创建的应用程序 */
async function closeSecret() {
  const destination = createdDestination.value
  delivery.clear()
  secretClient.value = ''
  createdDestination.value = ''
  if (destination) await navigateTo(destination, { replace: true })
}

/** 在输入应用名称后，旋转应用密钥 */
async function rotate(application: Application) {
  if (secretPending.value) return
  const name = contentText(application.name, application.name_i18n)
  const confirmed = await confirm({
    title: t('ui.rotate_the_secret_of_0', { 0: name }),
    message: application.disabled
      ? t('ui.application_secret_rotation_disabled')
      : t('ui.application_secret_overlap'),
    action: t('ui.rotate_secret'),
    danger: true,
    phrase: application.name,
    phraseLabel: t('ui.enter_the_application_name_to_confirm'),
  })
  if (!confirmed) return

  // 确认应用名称后才请求轮换，将新密钥交给一次性展示流程，等用户保存
  await run(async () => {
    const result = await delivery.issue(() =>
      sdk.call('postAdminClientsByIdRotateSecret', { params: { id: application.client_id } }),
    )
    if (delivery.accept(result.client_secret)) secretClient.value = application.client_id
  }, t('ui.secret_rotated_update_your_application_configuration_now'))
}

/** 在输入应用名称后删除该应用 */
async function remove(application: Application) {
  const name = contentText(application.name, application.name_i18n)
  const confirmed = await confirm({
    title: t('ui.delete_the_application_0', { 0: name }),
    message: t('ui.sign_in_and_access_for_this_application_stop_at_once'),
    action: t('ui.delete_the_application_permanently'),
    danger: true,
    phrase: application.name,
    phraseLabel: t('ui.enter_the_application_name_to_confirm'),
  })
  if (!confirmed) return
  await run(async () => {
    await sdk.call('deleteAdminClientsById', { params: { id: application.client_id } })
    resources.invalidate('applications')
    resources.invalidate(`mini-programs:${application.client_id}`)
    formDraft.reset()
    await navigateTo(registry.value)
  }, t('ui.application_deleted'))
}

const tabs = computed(() => {
  const all: { id: ApplicationSection; label: string }[] = [
    { id: 'settings', label: t('ui.general_settings') },
    { id: 'integration', label: t('ui.integration_guide') },
    { id: 'mini', label: t('ui.mini_program_login') },
    { id: 'branding', label: t('ui.branding') },
    { id: 'messaging', label: t('ui.sms_and_email') },
    { id: 'permissions', label: t('ui.user_data_permissions') },
    { id: 'security', label: t('ui.sign_in_and_security') },
    { id: 'logout', label: t('ui.sign_out_notifications') },
  ]
  return all.filter((tab) => {
    if (tab.id === 'mini') return !creating.value && !!savedMiniPlatform.value
    return !creating.value || !['integration', 'logout'].includes(tab.id)
  })
})

/** 当所选应用没有提供通用功能时，返回到通用部分 */
function keepOfferedSection() {
  if (!tabs.value.some((tab) => tab.id === selectedTab.value)) selectedTab.value = 'settings'
}
watch(tabs, keepOfferedSection)
</script>
<template>
  <div>
    <NuxtLink :to="registry" class="mb-5 inline-flex text-sm text-primary">{{
      t('ui.back_to_applications')
    }}</NuxtLink
    ><PageHeading
      eyebrow="APPLICATION DETAILS"
      :title="
        creating
          ? t('ui.create_application')
          : contentText(client?.name, client?.name_i18n) || t('ui.application_details')
      "
      :description="t('ui.manage_integration_branding_and_sign_in_security')"
    /><FormFeedback v-if="client || creating" :error="error" :success="success" class="mb-5" />
    <RevisionConflictNotice
      v-if="outdated"
      :message="t('ui.another_administrator_has_saved_newer_settings_so_your_changes_are')"
      :busy="busy"
      @rebase="run(rebase)"
    />
    <OneTimeSecret
      :value="secret"
      :title="t('ui.save_the_application_secret_now')"
      :hint="
        t('ui.the_secret_of_application_0_is_shown_only_this_once', {
          0: secretClient,
        })
      "
      :label="t('ui.application_secret')"
      @acknowledged="closeSecret"
    />
    <ReadState
      v-if="!client && !creating"
      class="panel"
      :loading="busy"
      :loaded="false"
      :error="error"
      :empty="false"
      :loading-text="t('ui.loading_applications')"
      @retry="run(load)"
    />
    <template v-if="(client || creating) && !createdDestination"
      ><div v-if="client" class="mb-6 flex flex-wrap gap-3 text-xs">
        <span class="mono">{{ client.client_id }}</span
        ><span class="pill" :class="client.disabled && 'pill-off'">{{
          client.disabled ? t('ui.disabled') : t('ui.enabled')
        }}</span
        ><span class="pill">{{ typeLabels[client.application_type] }}</span>
      </div>
      <AppTabs v-model="selectedTab" :tabs="tabs" :label="t('ui.application_settings')">
        <ApplicationIntegrationGuide
          v-if="client && selectedTab === 'integration'"
          :application="client"
        />
        <ApplicationLogoutDeliveries
          v-if="client && selectedTab === 'logout'"
          :client-id="client.client_id"
        />
        <MiniProgramSettings
          v-if="client && savedMiniPlatform"
          v-show="selectedTab === 'mini'"
          :key="`${client.client_id}:${savedMiniPlatform}`"
          ref="miniEditor"
          :application="client"
          :platform="savedMiniPlatform"
          :active="selectedTab === 'mini'"
          :disabled="busy"
        />
        <section
          v-if="creating"
          class="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-3"
          :aria-label="t('ui.choose_an_application_type')"
        >
          <button
            v-for="type in applicationTypes"
            :key="type.id"
            type="button"
            class="panel flex gap-4 p-5 text-left transition-colors"
            :class="
              draft.application_type === type.id ? 'ring-2 ring-primary' : 'hover:bg-base-200'
            "
            :aria-pressed="draft.application_type === type.id"
            :disabled="busy"
            @click="draft.application_type = type.id"
          >
            <AppIcon :name="type.icon" :size="28" />
            <span
              ><strong class="block">{{ type.label }}</strong
              ><span class="muted mt-2 block text-sm">{{ type.description }}</span></span
            >
          </button>
        </section>
        <form
          v-show="selectedTab !== 'mini'"
          :ref="validation.form"
          novalidate
          class="space-y-6"
          @input="validation.clear"
          @change="validation.clear"
          @submit.prevent="save"
        >
          <ApplicationMessagingEditor
            v-show="selectedTab === 'messaging'"
            ref="messagingEditor"
            :active="selectedTab === 'messaging'"
            v-model="draft.messaging"
          />
          <ApplicationGeneralSection
            v-show="selectedTab === 'settings'"
            v-model="draft"
            :creating="creating"
            :busy="busy"
          />
          <ApplicationMiniProgramSetup
            v-if="creating && miniPlatform"
            v-show="selectedTab === 'settings'"
            v-model:method="miniMethod"
            v-model:credentials="miniCredentials"
            :busy="busy"
          />
          <ApplicationBrandingSection v-show="selectedTab === 'branding'" v-model="draft" />
          <ApplicationScopesSection v-show="selectedTab === 'permissions'" v-model="draft" />
          <ApplicationSecuritySection v-show="selectedTab === 'security'" v-model="draft" />
          <ApplicationLogoutSection v-show="selectedTab === 'logout'" v-model="draft" />
          <div
            v-if="selectedTab !== 'integration'"
            class="sticky bottom-0 flex flex-wrap items-center justify-end gap-4 rounded-xl border border-base-300 bg-base-100 p-4 shadow-sm"
          >
            <p v-if="!creating && revokesTokens" class="muted mr-auto text-xs">
              {{ t('ui.these_sign_in_or_token_policy_changes_revoke_existing_tokens') }}
            </p>
            <button
              type="submit"
              class="btn btn-primary"
              :disabled="busy || outdated || (!creating && !formDraft.dirty.value)"
            >
              {{ creating ? t('ui.create_application') : t('ui.save_settings') }}
            </button>
          </div>
        </form>
        <ApplicationDangerZone
          v-if="client && selectedTab === 'settings'"
          v-model="draft"
          :application="client"
          :busy="busy"
          :secret-pending="secretPending"
          @rotate="rotate(client)"
          @remove="remove(client)"
        />
      </AppTabs>
    </template>
  </div>
</template>
