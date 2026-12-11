<script setup lang="ts">
/** 接收现有语言以及所选语言是否可以被移除 */
const props = defineProps<{ locales: string[]; removable?: boolean }>()
/** 绑定当前编辑语言的内容 */
const selected = defineModel<string>({ required: true })
/** 请求新的语言或移除选定的语言 */
const emit = defineEmits<{ add: [tag: string]; remove: [tag: string] }>()
const { t, locale } = useLocale()
const errorID = useId()
const tag = ref(''),
  error = ref('')
/** 返回显示的选项标签 */
function label(value: string) {
  if (value === 'default') return t('ui.default_content')
  try {
    return `${new Intl.DisplayNames([locale.value], { type: 'language' }).of(value)} · ${value}`
  } catch {
    return value
  }
}
/** 当输入指定了受支持的形式时，返回一个规范的语言标签 */
function canonicalTag(raw: string) {
  if (!raw || raw.length > 64 || /[_\s]/.test(raw)) return ''
  try {
    const canonical = Intl.getCanonicalLocales(raw)[0]
    return canonical === 'und' ? '' : canonical || ''
  } catch {
    return ''
  }
}

const limitReached = computed(
  () =>
    props.locales.filter((value) => value !== 'default').length >= 50 &&
    !props.locales.includes(canonicalTag(tag.value.trim())),
)

/** 添加有效的语言标签并选择进行编辑 */
function add() {
  const canonical = canonicalTag(tag.value.trim())

  // 先规范化语言标签，再检查数量上限，成功后把编辑器切到对应语言
  if (!canonical) {
    error.value = interfaceErrorMessage(ErrContentLanguageInvalid)
    return
  }
  if (limitReached.value) {
    error.value = t('ui.content_language_limit')
    return
  }
  if (!props.locales.includes(canonical)) emit('add', canonical)
  selected.value = canonical
  tag.value = ''
  error.value = ''
}
</script>
<template>
  <div class="@container space-y-2">
    <div
      class="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-x-2 gap-y-3 @md:grid-cols-[repeat(2,minmax(0,1fr))_auto]"
    >
      <label class="field col-span-full @md:col-span-1"
        >{{ t('ui.editing_language') }}
        <select v-model="selected" class="select">
          <option v-for="value in locales" :key="value" :value="value">{{ label(value) }}</option>
        </select>
      </label>
      <label class="field"
        >{{ t('ui.add_language') }}
        <input
          v-model="tag"
          class="input"
          :aria-invalid="error ? true : undefined"
          :aria-describedby="error ? errorID : undefined"
          :placeholder="t('ui.e_g_ja_fr_pt_br')"
          @input="error = ''"
          @keydown.enter.prevent="add"
        />
      </label>
      <button type="button" class="btn btn-outline h-12" :disabled="limitReached" @click="add">
        {{ t('ui.add') }}
      </button>
    </div>
    <p v-if="error" :id="errorID" role="alert" class="text-xs text-error">{{ error }}</p>
    <button
      v-if="removable && selected !== 'default'"
      type="button"
      class="btn btn-ghost btn-sm text-error"
      @click="emit('remove', selected)"
    >
      {{ t('ui.remove_language') }}
    </button>
  </div>
</template>
