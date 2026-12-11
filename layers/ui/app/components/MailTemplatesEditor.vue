<script setup lang="ts">
import { normaliseLocale, translate } from '../i18n/runtime'
import type { MailTemplate } from '@cerunite/sdk/api'
/** 允许独立发布的编辑器为现有纯文本模板增补 HTML 正文 */
type EditableMailTemplate = MailTemplate & { html?: string }
/** 绑定每种语言的验证邮件模板 */
const templates = defineModel<Record<string, EditableMailTemplate>>({ required: true })
/** 绑定正在编辑的语言 */
const locale = defineModel<string>('locale', { required: true })
/** 接收模板的验证名称前缀以及必须保持不变的语言 */
const props = defineProps<{ prefix: string; fixedLocale?: string }>()
const { t } = useLocale()
const variables = ['{{brand}}', '{{code}}', '{{minutes}}', '{{purpose}}'].join(' ')
const locales = computed(() => Object.keys(templates.value).sort())
const showPreview = ref(false)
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
/** 在隔离的预览中替换示例数据，禁止脚本、表单和外部资源 */
const preview = computed(() => {
  const sample: Record<string, string> = {
    brand: 'Cerunite',
    code: '123456',
    minutes: '10',
    purpose: translate(normaliseLocale(locale.value) ?? 'en', 'ui.sign_in'),
  }
  const markup = templates.value[locale.value]?.html ?? ''
  const policy =
    "default-src 'none'; style-src 'unsafe-inline'; img-src data:; form-action 'none'; base-uri 'none'"
  const content = markup.replace(
    /{{(brand|code|minutes|purpose)}}/g,
    (_, name: string) => sample[name] ?? '',
  )
  return `<meta http-equiv="Content-Security-Policy" content="${policy}">${content}`
})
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
      <label class="field"
        >{{ t('ui.email_html_body') }}
        <textarea
          v-model="templates[locale]!.html"
          :data-validation-field="`${prefix}.${locale}.html`"
          :lang="locale"
          class="textarea font-mono"
          rows="9"
          maxlength="65536"
          spellcheck="false"
        />
        <small>{{ t('ui.email_html_hint') }}</small>
      </label>
      <details
        v-if="templates[locale]!.html"
        @toggle="showPreview = ($event.currentTarget as HTMLDetailsElement).open"
      >
        <summary class="cursor-pointer text-sm text-primary">
          {{ t('ui.preview_html_email') }}
        </summary>
        <iframe
          v-if="showPreview"
          :srcdoc="preview"
          :title="t('ui.preview_html_email')"
          sandbox=""
          referrerpolicy="no-referrer"
          tabindex="-1"
          inert
          class="mt-3 h-72 w-full rounded-xl border border-base-300 bg-white"
        />
      </details>
    </template>
    <p class="muted text-xs">
      {{ t('ui.available_variables_0_the_body_must_include_the_code_variable', { 0: variables }) }}
    </p>
  </div>
</template>
