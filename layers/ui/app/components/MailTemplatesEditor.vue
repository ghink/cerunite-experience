<script setup lang="ts">
import type { MailTemplate } from '@cerunite/sdk/api'
/** 绑定每种语言的验证邮件模板 */
const templates = defineModel<Record<string, MailTemplate>>({ required: true })
/** 绑定正在编辑的语言 */
const locale = defineModel<string>('locale', { required: true })
/** 接收模板的验证名称前缀以及必须保持不变的语言 */
const props = defineProps<{ prefix: string; fixedLocale?: string }>()
const { t } = useLocale()
const variables = ['{{brand}}', '{{code}}', '{{minutes}}', '{{purpose}}'].join(' ')
const locales = computed(() => Object.keys(templates.value).sort())
const removable = computed(() => locales.value.length > 1 && locale.value !== props.fixedLocale)

/** 添加了一个语言的空模板 */
function add(tag: string) {
  templates.value[tag] = { subject: '', body: '' }
}

/** 移除一种语言的模板，并编辑另一种语言 */
function remove(tag: string) {
  if (!removable.value) return
  delete templates.value[tag]
  locale.value = props.fixedLocale || locales.value[0] || ''
}
</script>
<template>
  <div class="space-y-5" :data-validation-group="prefix">
    <ContentLanguageSelect
      v-model="locale"
      :locales="locales"
      :removable="removable"
      @add="add"
      @remove="remove"
    />
    <template v-if="templates[locale]">
      <label class="field"
        >{{ t('ui.email_subject')
        }}<input
          v-model="templates[locale]!.subject"
          :data-validation-field="`${prefix}.${locale}.subject`"
          :lang="locale"
          class="input"
          required
          maxlength="200"
      /></label>
      <label class="field"
        >{{ t('ui.plain_text_body')
        }}<textarea
          v-model="templates[locale]!.body"
          :data-validation-field="`${prefix}.${locale}.body`"
          :lang="locale"
          class="textarea"
          rows="5"
          required
          maxlength="4000"
        />
      </label>
    </template>
    <p class="muted text-xs">
      {{ t('ui.available_variables_0_the_body_must_include_the_code_variable', { 0: variables }) }}
    </p>
  </div>
</template>
