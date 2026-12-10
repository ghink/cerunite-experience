<script setup lang="ts">
import { emptySmsTemplates, templateKey, type SmsTemplates } from '../utils/messageTemplates'
/** 绑定每种语言的短信模板 */
const templates = defineModel<SmsTemplates>({ required: true })
/** 将编辑后的参数映射绑定为 JSON 文本 */
const mappings = defineModel<Record<string, string>>('mappings', { required: true })
/** 将编辑后的参数顺序以逗号分隔的名称进行绑定 */
const orders = defineModel<Record<string, string>>('orders', { required: true })
/** 绑定正在编辑的语言 */
const locale = defineModel<string>('locale', { required: true })
/** 获取模板的验证名称前缀 */
defineProps<{ prefix: string }>()
const { t } = useLocale()
const purposes = useMessagePurposes()
const locales = computed(() => Object.keys(templates.value).sort())

/** 为某种语言添加空模板和参数草稿 */
function add(tag: string) {
  templates.value[tag] = emptySmsTemplates()
  for (const purpose of Object.keys(templates.value[tag])) {
    mappings.value[templateKey(tag, purpose)] = '{}'
    orders.value[templateKey(tag, purpose)] = ''
  }
}

/** 删除一种语言的模板和参数草稿，并编辑另一种语言 */
function remove(tag: string) {
  if (locales.value.length <= 1) return
  for (const purpose of Object.keys(templates.value[tag] ?? {})) {
    delete mappings.value[templateKey(tag, purpose)]
    delete orders.value[templateKey(tag, purpose)]
  }
  delete templates.value[tag]
  locale.value = locales.value[0] || ''
}
</script>
<template>
  <div class="space-y-5" :data-validation-group="prefix">
    <ContentLanguageSelect
      v-model="locale"
      :locales="locales"
      :removable="locales.length > 1"
      @add="add"
      @remove="remove"
    />
    <div
      v-for="purpose in purposes"
      :key="purpose.id"
      class="space-y-3 border-t border-base-300 pt-4"
    >
      <template v-if="templates[locale]?.[purpose.id]">
        <h3 class="font-medium">{{ purpose.label }}</h3>
        <div class="field-grid grid gap-4 sm:grid-cols-2">
          <label class="field"
            >{{ t('ui.provider_template_id')
            }}<input
              v-model.trim="templates[locale]![purpose.id]!.template_id"
              :data-validation-field="`${prefix}.${locale}.${purpose.id}.template_id`"
              class="input"
              maxlength="128"
          /></label>
          <label class="field"
            >{{ t('ui.sms_signature')
            }}<input
              v-model.trim="templates[locale]![purpose.id]!.sign_name"
              :data-validation-field="`${prefix}.${locale}.${purpose.id}.sign_name`"
              class="input"
              v-bind="codePointLimit(80)"
          /></label>
        </div>
        <label class="field"
          >{{ t('ui.parameter_mappings_json')
          }}<textarea
            v-model="mappings[templateKey(locale, purpose.id)]"
            :data-validation-field="`${prefix}.${locale}.${purpose.id}.parameters`"
            class="textarea mono"
            rows="3"
            maxlength="2000"
          />
        </label>
        <label class="field"
          >{{ t('ui.parameter_order_comma_separated')
          }}<input
            v-model="orders[templateKey(locale, purpose.id)]"
            :data-validation-field="`${prefix}.${locale}.${purpose.id}.parameter_order`"
            class="input mono"
            maxlength="300"
            placeholder="verification, ttl"
          /><span class="muted text-xs">{{
            t('ui.for_tencent_cloud_and_ucloud_follow_the_template_order_other')
          }}</span></label
        >
      </template>
    </div>
  </div>
</template>
