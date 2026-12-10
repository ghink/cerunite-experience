<script setup lang="ts">
import type { ApplicationMessaging, InstanceSettings } from '@cerunite/sdk/api'
/** 在显示相关部分之前，延迟加载投递设置 */
const props = defineProps<{ active?: boolean }>()
/** 绑定应用的消息路由和模板 */
const value = defineModel<ApplicationMessaging>({ required: true })
const { t } = useLocale()
const settings = useInstanceSettings()
const instance = useLatestQuery<InstanceSettings | null>(null)
const { data: defaults } = instance
const mailLocale = ref('')
const smsLocale = ref('')
const mappings = ref<Record<string, string>>({})
const orders = ref<Record<string, string>>({})
const mailLocales = computed(() => Object.keys(value.value.code_mail_templates ?? {}).sort())
const smsLocales = computed(() => Object.keys(value.value.sms_templates ?? {}).sort())
const parameters = computed<ParameterDrafts>(() => ({
  mappings: mappings.value,
  orders: orders.value,
}))

/** 编辑包含被拒绝模板字段的语言 */
function reveal(field: string) {
  const [, group, language] = field.split('.')
  if (group === 'code_mail_templates' && language && mailLocales.value.includes(language))
    mailLocale.value = language
  if (group === 'sms_templates' && language && smsLocales.value.includes(language))
    smsLocale.value = language
}
useConfigurationFieldGroup(() => 'messaging', reveal)

/** 重新构建短信模板的参数文本，并编辑它们的第一语言版本 */
function resetSms() {
  const drafts = parameterDrafts(value.value.sms_templates)
  mappings.value = drafts.mappings
  orders.value = drafts.orders
  smsLocale.value = smsLocales.value[0] || ''
}

/** 显示从原始语言加载的新消息设置 */
function reset() {
  mailLocale.value = mailLocales.value[0] || ''
  resetSms()
}
watch(() => value.value, reset, { immediate: true })

/** 读取实例模板，应用程序从自己的模板中启动模板 */
function loadDefaults() {
  return instance.load((signal) => settings.read(false, signal))
}
onMounted(() =>
  watch(
    () => props.active,
    (active) => {
      if (active && !instance.loaded.value && !instance.loading.value) void loadDefaults()
    },
    { immediate: true },
  ),
)

/** 从实例模板中启动应用程序电子邮件模板，或返回到它们 */
function toggleMail(event: Event) {
  if (!defaults.value) return
  value.value.code_mail_templates = (event.target as HTMLInputElement).checked
    ? structuredClone(toRaw(defaults.value.code_mail_templates))
    : null
  mailLocale.value = mailLocales.value[0] || ''
}

/** 从实例模板中启动应用短信模板，或返回到这些模板 */
function toggleSms(event: Event) {
  if (!defaults.value) return
  value.value.sms_templates = (event.target as HTMLInputElement).checked
    ? structuredClone(toRaw(defaults.value.sms_templates))
    : null
  resetSms()
}

/** 暴露了编辑后的短信参数文本，该文本由应用程序编辑器跟踪并提交 */
defineExpose({ parameters })
</script>
<template>
  <div class="space-y-6">
    <section class="panel space-y-5 p-6">
      <h2 class="section-title">{{ t('ui.message_delivery_assignments') }}</h2>
      <MessageRoutesEditor v-model="value.routes" application :active="active" />
    </section>
    <ReadState
      v-if="!defaults"
      class="panel"
      :loading="instance.loading.value"
      :loaded="false"
      :error="instance.error.value"
      :empty="false"
      :loading-text="t('ui.loading_the_instance_templates')"
      @retry="loadDefaults"
    />
    <section class="panel space-y-5 p-6">
      <label class="flex items-center gap-3 font-semibold"
        ><input
          type="checkbox"
          class="checkbox"
          :checked="mailLocales.length > 0"
          :disabled="!defaults"
          data-validation-field="messaging.code_mail_templates"
          @change="toggleMail"
        />{{ t('ui.custom_verification_email_templates') }}</label
      >
      <p v-if="!value.code_mail_templates || !mailLocales.length" class="muted text-sm">
        {{ t('ui.use_system_email_templates') }}
      </p>
      <MailTemplatesEditor
        v-else
        v-model="value.code_mail_templates"
        v-model:locale="mailLocale"
        prefix="messaging.code_mail_templates"
      />
    </section>
    <section class="panel space-y-5 p-6">
      <label class="flex items-center gap-3 font-semibold"
        ><input
          type="checkbox"
          class="checkbox"
          :checked="smsLocales.length > 0"
          :disabled="!defaults"
          data-validation-field="messaging.sms_templates"
          @change="toggleSms"
        />{{ t('ui.custom_sms_templates_and_signatures') }}</label
      >
      <p v-if="!value.sms_templates || !smsLocales.length" class="muted text-sm">
        {{ t('ui.use_system_sms_templates_and_signatures') }}
      </p>
      <SmsTemplatesEditor
        v-else
        v-model="value.sms_templates"
        v-model:mappings="mappings"
        v-model:orders="orders"
        v-model:locale="smsLocale"
        prefix="messaging.sms_templates"
      />
    </section>
  </div>
</template>
