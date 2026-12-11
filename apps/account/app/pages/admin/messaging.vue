<script setup lang="ts">
import type { InstanceSettings } from '@cerunite/sdk/api'
import { deliverySettingKeys } from '~/utils/messageSettings'
const { t } = useLocale()
const { confirm } = useConfirmation()
definePageMeta({ middleware: 'admin' })
useHead(() => ({ title: t('ui.sms_and_email') }))
const sdk = useCeruniteAPI('admin'),
  { busy, error, success, run } = useFeedback()
const instance = useInstanceSettings()
const publicConfiguration = usePublicConfig()
type Settings = Pick<InstanceSettings, (typeof deliverySettingKeys)[number]>
const settings = ref<Settings | null>(null)
const sections = ['delivery', 'email', 'sms'] as const
const selectedTab = useRouteTab(sections, 'delivery')
const tabs = computed((): { id: (typeof sections)[number]; label: string }[] => [
  { id: 'delivery', label: t('ui.delivery_settings') },
  { id: 'email', label: t('ui.email_templates') },
  { id: 'sms', label: t('ui.sms_templates') },
])
const smsLocales = computed(() => Object.keys(settings.value?.sms_templates ?? {}).sort())
const mailLocales = computed(() => Object.keys(settings.value?.code_mail_templates ?? {}).sort())
const mailLocale = ref('zh-CN'),
  smsLocale = ref('zh-CN')
const smsMappings = ref<Record<string, string>>({})
const smsOrders = ref<Record<string, string>>({})

/** 应用保存的投递设置和可编辑的模板草稿 */
function applySettings(value: InstanceSettings) {
  const current = structuredClone(toRaw(value))
  const applied = Object.fromEntries(
    deliverySettingKeys.map((key) => [key, current[key]]),
  ) as Settings
  settings.value = applied

  // 从存储的模板中重新构建可编辑的参数文本
  const drafts = parameterDrafts(applied.sms_templates)
  smsMappings.value = drafts.mappings
  smsOrders.value = drafts.orders
}

// 在模板刷新后保持所选语言
watch([mailLocales, smsLocales], ([mail, sms]) => {
  if (settings.value && !mail.includes(mailLocale.value))
    mailLocale.value = settings.value.default_locale
  if (!sms.includes(smsLocale.value)) smsLocale.value = sms[0] || ''
})

const formDraft = useFormDraft(() => ({
  settings: settings.value,
  mappings: smsMappings.value,
  orders: smsOrders.value,
}))

// 离开编辑页前检查草稿，存在未保存改动时交给用户决定
useUnsavedChangesGuard(() => formDraft.dirty.value)

/** 在明确丢弃当前草稿后重新加载保存的设置 */
async function reload() {
  // 重新载入会覆盖本地消息设置，草稿已有修改时先让用户确认
  if (
    formDraft.dirty.value &&
    !(await confirm({
      title: t('ui.reload_saved_settings'),
      message: t('ui.reloading_will_discard_your_unsaved_changes_continue'),
      action: t('ui.discard_changes_and_reload'),
      danger: true,
    }))
  )
    return
  await run(() => load(true))
}

/** 在刷新后恢复模板及其可编辑的参数文本 */
function restoreMessageDraft(
  draft: ReturnType<typeof formDraft.capture>,
  entered: ReturnType<typeof formDraft.capture>,
) {
  if (!draft.settings || !entered.settings) return
  const templates = draft.settings.sms_templates
  for (const [language, group] of Object.entries(entered.settings.sms_templates)) {
    for (const [purpose, template] of Object.entries(group)) {
      if (templates[language]?.[purpose]) continue
      const key = templateKey(language, purpose)
      if (!Object.hasOwn(draft.mappings, key) && !Object.hasOwn(draft.orders, key)) continue

      // 保留模板中输入的参数文本，其保存版本已被移除
      if (!templates[language]) templates[language] = group
      else templates[language][purpose] = template
    }
  }
  const defaults = parameterDrafts(templates)
  settings.value = draft.settings
  smsMappings.value = { ...defaults.mappings, ...draft.mappings }
  smsOrders.value = { ...defaults.orders, ...draft.orders }
}

/** 将草案以提交的设置形式呈现，并应用了编辑过的短信参数 */
function messageInput(submitted: ReturnType<typeof formDraft.capture>) {
  const { mappings, orders } = submitted
  const edited = submitted.settings
  if (!edited) throw ErrConfigurationInvalid
  return {
    ...edited,
    sms_templates: templatesWithParameters(
      edited.sms_templates,
      { mappings, orders },
      'sms_templates',
    ),
  }
}

/** 打开包含被拒绝字段的模板语言或投递部分 */
function revealValidation(field: string) {
  const [group, language] = field.split('.')
  if (group === 'code_mail_templates' || group === 'default_locale') {
    selectedTab.value = 'email'
    if (language && mailLocales.value.includes(language)) mailLocale.value = language
  } else if (group === 'sms_templates') {
    selectedTab.value = 'sms'
    if (language && smsLocales.value.includes(language)) smsLocale.value = language
  } else selectedTab.value = 'delivery'
}
const saved = useSettingsRevision({
  capture: formDraft.capture,
  saved: formDraft.saved,
  reset: formDraft.reset,
  restore: restoreMessageDraft,
  fields: messageInput,
  apply: applySettings,
})
const { load, outdated, revision } = saved
onMounted(() => run(load))

// 把表单控件与服务端字段路径关联，使提交错误能定位到对应输入项
const validation = useConfigurationValidation(
  () => JSON.stringify(formDraft.capture()),
  revealValidation,
)

/** 在保留后续输入的同时保存消息设置 */
async function save() {
  await run(
    () =>
      validation.execute(async () => {
        // 保存这次提交的草稿副本，以便在请求返回后辨认用户随后输入的改动
        const submitted = formDraft.capture()
        const stored = await sdk
          .call('patchAdminSettings', {
            body: { ...messageInput(submitted), expected_revision: revision.value },
          })
          .catch(saved.observe)
        instance.invalidate()
        publicConfiguration.invalidate()
        revision.value = stored.revision
        formDraft.accept(submitted, () => {
          applySettings(stored)
        })
      }),
    t('ui.sms_and_email_settings_saved'),
  )
}

/** 在保留此页面上所做的更改的同时加载最新设置 */
async function rebase() {
  await run(saved.rebase, saved.summary)
}
</script>
<template>
  <div>
    <PageHeading
      :title="t('ui.sms_and_email')"
      :description="t('ui.manage_delivery_channels_message_purposes_and_notification_content')"
      ><button type="button" class="btn btn-outline" :disabled="busy" @click="reload">
        {{ t('ui.reload_saved_settings') }}
      </button></PageHeading
    >
    <FormFeedback :error="error" :success="success" class="mb-5" />
    <RevisionConflictNotice
      v-if="outdated"
      :message="t('ui.another_administrator_has_saved_newer_settings_so_your_changes_are')"
      :busy="busy"
      @rebase="rebase"
    />
    <p v-if="!settings && busy" class="panel empty-state">{{ t('ui.loading') }}</p>
    <template v-if="settings">
      <AppTabs v-model="selectedTab" :tabs="tabs" :label="t('ui.message_settings_categories')">
        <form
          :ref="validation.form"
          novalidate
          class="space-y-6"
          @input="validation.clear"
          @change="validation.clear"
          @submit.prevent="save"
        >
          <section v-if="selectedTab === 'delivery'" class="panel space-y-5 p-6">
            <h2 class="section-title">{{ t('ui.message_delivery_assignments') }}</h2>
            <MessageRoutesEditor
              v-model="settings.message_routes"
              v-model:priority="settings.message_priority"
            />
          </section>
          <section v-if="selectedTab === 'delivery'" class="panel space-y-5 p-6">
            <h2 class="section-title">{{ t('ui.security_change_notifications') }}</h2>
            <label class="flex items-start gap-3 text-sm"
              ><input
                v-model="settings.security_notifications"
                data-validation-field="security_notifications"
                type="checkbox"
                class="mt-1"
              /><span
                >{{ t('ui.send_account_security_emails')
                }}<small class="muted mt-1 block">{{
                  t('ui.send_email_alerts_when_account_security_details_change_set_up')
                }}</small></span
              ></label
            >
            <label class="flex items-start gap-3 text-sm"
              ><input
                v-model="settings.security_notifications_sms"
                data-validation-field="security_notifications_sms"
                type="checkbox"
                class="mt-1"
              /><span
                >{{ t('ui.send_account_security_notices_by_sms')
                }}<small class="muted mt-1 block">{{
                  t('ui.send_sms_alerts_when_account_security_details_change_set_up')
                }}</small></span
              ></label
            >
          </section>
          <section v-if="selectedTab === 'email'" class="panel space-y-5 p-6">
            <h2 class="section-title">{{ t('ui.verification_email_templates') }}</h2>
            <p class="muted text-xs">
              {{ t('ui.set_content_for_each_language_the_user_s_preferred_language') }}
            </p>
            <label class="field"
              >{{ t('ui.default_language')
              }}<select
                v-model="settings.default_locale"
                data-validation-field="default_locale"
                class="select"
              >
                <option v-for="tag in mailLocales" :key="tag" :value="tag">{{ tag }}</option>
              </select></label
            >
            <MailTemplatesEditor
              v-model="settings.code_mail_templates"
              v-model:locale="mailLocale"
              prefix="code_mail_templates"
              :fixed-locale="settings.default_locale"
            />
          </section>
          <section v-if="selectedTab === 'sms'" class="panel space-y-5 p-6">
            <h2 class="section-title">{{ t('ui.sms_provider_templates') }}</h2>
            <p class="muted text-sm">
              {{ t('ui.choose_approved_sms_templates_for_each_language_and_purpose') }}
            </p>
            <p class="muted text-xs">
              {{ t('ui.match_template_content_to_verification_codes_and_security_notices') }}
            </p>
            <SmsTemplatesEditor
              v-model="settings.sms_templates"
              v-model:mappings="smsMappings"
              v-model:orders="smsOrders"
              v-model:locale="smsLocale"
              prefix="sms_templates"
            />
          </section>
          <button type="submit" class="btn btn-primary" :disabled="busy">
            {{ t('ui.save_settings_2') }}
          </button>
        </form>
      </AppTabs>
    </template>
  </div>
</template>
