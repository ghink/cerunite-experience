<script setup lang="ts">
import type {
  Application,
  DirectMiniProgramInput,
  MiniProgramConnection,
  MiniProgramConnectionPage,
} from '@cerunite/sdk/api'
/** 接收保存的应用、其小程序平台以及该部分的可见和可编辑状态 */
const props = withDefaults(
  defineProps<{
    application: Application
    platform: 'wechat' | 'alipay'
    active?: boolean
    disabled?: boolean
  }>(),
  { active: true },
)
const { t } = useLocale()
const sdk = useCeruniteAPI('admin')
const resources = useResourceReads()
const { busy, error, success, run, mutate } = useConfirmedMutation()
const inventory = useLatestQuery<MiniProgramConnectionPage>({
  items: [],
  providers: [],
  page: 1,
  page_size: 25,
  total: 0,
})
const cacheKey = computed(
  () => `mini-programs:${encodeURIComponent(props.application.client_id)}` as const,
)
const items = computed(() => inventory.data.value.items)
const connection = shallowRef<MiniProgramConnection>()
const page = computed(() => inventory.data.value.page)
const total = computed(() => inventory.data.value.total)
const next = computed(() => page.value * inventory.data.value.page_size < total.value)
let requestedPage = 1
let connectionPage = 1
const delegations = computed(() => items.value.filter((item) => item.access_mode !== 'direct'))
const provider = computed(() =>
  inventory.data.value.providers.find((item) => item.platform === props.platform),
)
const credentials = ref<DirectMiniProgramInput>({ platform: props.platform, app_id: '' })
const formDraft = useFormDraft(() => credentials.value)
const title = computed(() =>
  props.platform === 'wechat' ? t('ui.wechat_mini_program') : t('ui.alipay_mini_program'),
)
/** 检查凭据是否有未保存的更改 */
defineExpose({ dirty: formDraft.dirty })

// 离开编辑页前检查草稿，存在未保存改动时交给用户决定
useUnsavedChangesGuard(() => formDraft.dirty.value)

/** 在保存或离开编辑器后清除凭据字段 */
function clearSecrets() {
  credentials.value.app_secret = ''
  credentials.value.private_key = ''
  credentials.value.public_key = ''
}

/** 读取一页连接信息和当前平台提供方目录 */
function readPage(number: number, refresh: boolean, signal: AbortSignal) {
  const params = { id: props.application.client_id }
  const query = { page: number, platform: props.platform }
  const key = `${cacheKey.value}:${props.platform}:${number}` as const
  return resources.read(
    key,
    (sharedSignal) =>
      sdk.call('getAdminClientsByIdMiniPrograms', { params, query, signal: sharedSignal }),
    refresh,
    signal,
  )
}

/** 当显示的页面包含其他连接时，保留选定的直接连接 */
function rememberConnection() {
  const shown = items.value.find(
    (item) =>
      item.access_mode === 'direct' && (!connection.value || item.id === connection.value.id),
  )
  if (shown) {
    connection.value = shown
    connectionPage = page.value
  } else if (total.value <= inventory.data.value.page_size) {
    connection.value = items.value.find((item) => item.access_mode === 'direct')
    connectionPage = page.value
  }
}

/** 读取页面并在表单没有未保存的编辑时恢复保存的凭据 */
async function load(refresh = false, number = page.value) {
  requestedPage = number
  const shown = await inventory.load(async (signal) => {
    const result = await readPage(number, refresh, signal)
    const last = Math.max(1, Math.ceil(result.total / result.page_size))
    return last < number && !signal.aborted ? readPage(last, refresh, signal) : result
  })
  if (!shown) return
  rememberConnection()
  if (formDraft.dirty.value) return
  credentials.value = { platform: props.platform, app_id: connection.value?.app_id || '' }
  formDraft.reset()
}

/** 读取与当前显示的页面相邻的页面 */
function turn(delta: number) {
  return load(false, Math.max(1, page.value + delta))
}

/** 重复最近请求的页面 */
function retry() {
  return load(true, requestedPage)
}

/** 在再次读取保存的连接之前，丢弃已更改的资源清单数据 */
function changed(number = page.value) {
  resources.invalidate(cacheKey.value)
  return load(false, number)
}

/** 在授权可能在其他地方发生变化时，当窗口重新获得焦点时，会再次读取连接信息 */
function refreshOnFocus() {
  if (props.active && delegations.value.length && !busy.value && !inventory.loading.value)
    void load(true)
}
onMounted(() => {
  watch(
    () => props.active,
    (active) => {
      if (active && !inventory.loading.value) void load()
    },
    { immediate: true },
  )
  window.addEventListener('focus', refreshOnFocus)
})
onBeforeUnmount(() => {
  clearSecrets()
  window.removeEventListener('focus', refreshOnFocus)
})

/** 保存应用程序自身小程序的凭据 */
async function save() {
  await run(async () => {
    await sdk.call('postAdminClientsByIdMiniProgramsDirect', {
      params: { id: props.application.client_id },
      body: {
        ...formDraft.capture(),
        connection_id: connection.value?.id || '',
        authority_epoch: connection.value?.authority_epoch ?? 0,
      },
    })
    clearSecrets()
    formDraft.reset()
    await changed(connectionPage)
  }, t('ui.mini_program_settings_saved'))
}

/** 在确认后禁用该应用的迷你程序登录功能 */
function disconnect() {
  const direct = connection.value

  // 确认框绑定打开时的小程序，切换到另一项后旧操作应失效
  if (!direct) return
  return mutate(
    {
      title: t('ui.disable_mini_program_sign_in'),
      message: t('ui.disabling_invalidates_existing_logins_for_this_mini_program_continue'),
      action: t('ui.disable'),
      danger: true,
    },
    () => sdk.call('postAdminMiniProgramsByIdDisconnect', { params: { id: direct.id } }),
    {
      /** 确保选定的直接连接仍然拥有该操作权限 */
      current: () => connection.value?.id === direct.id,
      message: t('ui.mini_program_disabled'),
      /** 重新加载包含修改后连接的页面 */
      refresh: () => changed(connectionPage),
    },
  )
}
</script>
<template>
  <div class="space-y-6">
    <FormFeedback :error="error" :success="success" />
    <ReadState
      class="space-y-6"
      :class="{ panel: !inventory.loaded.value }"
      :loading="inventory.loading.value"
      :loaded="inventory.loaded.value"
      :error="inventory.error.value"
      :empty="false"
      :loading-text="t('ui.loading')"
      @retry="retry"
    >
      <form
        v-if="connection || !delegations.length"
        class="panel space-y-5 p-6"
        @submit.prevent="save"
      >
        <div class="flex flex-wrap items-center gap-3">
          <img :src="`/connectors/${platform}.ico`" class="h-9 w-9" alt="" />
          <h2 class="section-title">{{ title }}</h2>
          <span
            v-if="connection"
            class="pill"
            :class="connection.status !== 'active' && 'pill-off'"
            >{{ connection.status === 'active' ? t('ui.enabled') : t('ui.disabled') }}</span
          >
        </div>
        <p class="muted text-sm">
          {{ t('ui.manage_mini_program_login_credentials_for_this_application') }}
        </p>
        <MiniProgramCredentials
          v-model="credentials"
          :locked="!!connection"
          :updating="connection?.status === 'active'"
          :disabled="busy || disabled"
        />
        <div v-if="connection" class="text-sm">
          <p class="muted">{{ t('ui.connection_id') }}</p>
          <p class="mono break-all">{{ connection.id }}</p>
        </div>
        <div class="flex flex-wrap gap-3">
          <button type="submit" class="btn btn-primary" :disabled="busy || disabled">
            {{
              connection?.status === 'active' ? t('ui.update_credentials') : t('ui.save_and_enable')
            }}
          </button>
          <button
            v-if="connection?.status === 'active'"
            type="button"
            class="btn btn-outline"
            :disabled="busy || disabled"
            @click="disconnect"
          >
            {{ t('ui.disable') }}
          </button>
        </div>
      </form>
      <details
        v-if="!connection || delegations.length"
        class="panel p-6"
        :open="delegations.length > 0"
      >
        <summary class="cursor-pointer font-semibold">
          {{ t('ui.third_party_platform_authorisation') }}
        </summary>
        <div class="mt-5">
          <MiniProgramConnections
            :application="application"
            :platform="platform"
            :connections="delegations"
            :provider="provider"
            :refreshing="inventory.loading.value"
            :refresh="changed"
          />
        </div>
      </details>
      <PageControls
        v-if="page > 1 || next"
        :page="page"
        :total="total"
        :previous="page > 1"
        :next="next"
        :busy="busy || inventory.loading.value"
        @turn="turn"
      />
    </ReadState>
  </div>
</template>
