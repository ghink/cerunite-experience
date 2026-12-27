<script setup lang="ts">
// cspell:ignore dialog
import { callingCodes, nationalPhone, phoneLike, splitPhone } from '../utils/phone'
/** 将用户名、电子邮件地址或国际电话号码与所属表单绑定 */
const model = defineModel<string>({ required: true })
/** 接收可见的字段标签和自动填充设置 */
withDefaults(
  defineProps<{
    label: string
    autocomplete?: string
    placeholder?: string | undefined
  }>(),
  {
    autocomplete: 'username',
    placeholder: 'name@example.com',
  },
)
const { t, locale } = useLocale()
const regionPreference = 'cerunite.calling-region'
const region = ref('CN')
const raw = ref('')
const phoneMode = ref(false)
const search = ref('')
const searchInput = ref<HTMLInputElement>()
const field = ref<HTMLInputElement>()
const selector = useSelectorFocus(() => searchInput.value)
const { open } = selector
const inputID = useId()
const optionsID = `${inputID}-regions`
const selected = computed(
  () => callingCodes.find((c) => c.region === region.value) ?? callingCodes[0],
)
const isPhone = computed(
  () => !!selected.value && phoneMode.value && nationalPhone(raw.value, true),
)
const identifier = computed(() =>
  selected.value && (isPhone.value || nationalPhone(raw.value))
    ? `+${selected.value.dial}${raw.value.replace(/\D/g, '')}`
    : raw.value.trim(),
)
const names = computed(() => new Intl.DisplayNames([locale.value], { type: 'region' }))
const chinese = new Intl.DisplayNames(['zh-CN'], { type: 'region' })
const english = new Intl.DisplayNames(['en'], { type: 'region' })
const countries = computed(() =>
  callingCodes
    .filter(matchesSearch)
    .sort((a, b) =>
      a.region === 'CN'
        ? -1
        : b.region === 'CN'
          ? 1
          : (names.value.of(a.region) ?? a.region).localeCompare(
              names.value.of(b.region) ?? b.region,
              locale.value,
            ),
    ),
)

/** 检测候选区域是否已知调用代码 */
function availableRegion(value: string | null | undefined): value is string {
  return !!value && callingCodes.some(({ region: candidate }) => candidate === value)
}

/** 读取选定的调用代码或从浏览器语言中获取初始区域 */
function preferRegion() {
  try {
    const stored = window.localStorage.getItem(regionPreference)
    if (availableRegion(stored)) return stored
  } catch {
    // 浏览器存储可能不可用
  }
  for (const language of navigator.languages.length ? navigator.languages : [navigator.language]) {
    try {
      const inferred = new Intl.Locale(language).maximize().region
      if (availableRegion(inferred)) return inferred
    } catch {
      // 忽略格式错误的语言标签
    }
  }
  return 'CN'
}

/** 在浏览器存储可用时，记住用户选择的调用代码 */
function rememberRegion() {
  try {
    window.localStorage.setItem(regionPreference, region.value)
  } catch {
    // 浏览器存储可能不可用
  }
}

onMounted(() => {
  if (!phoneMode.value && !raw.value) region.value = preferRegion()
})

/** 对比调用代码与两种界面语言中的搜索文本 */
function matchesSearch(code: { region: string; dial: string }) {
  const query = search.value.trim().toLowerCase()
  const label = `${code.region} +${code.dial} ${chinese.of(code.region)} ${english.of(code.region)}`
  return !query || label.toLowerCase().includes(query)
}

/** 发布输入的用户名、电子邮件地址或国际电话号码 */
function publish() {
  model.value = identifier.value
}

/** 将输入的调用代码放入选择器中，并报告是否找到了该代码 */
function adoptCallingCode(value: string) {
  if (!value.trim().startsWith('+') || !phoneLike(value)) return false
  const parsed = splitPhone(value, region.value)
  if (!parsed || parsed.number.length < 3) return false

  region.value = parsed.region
  raw.value = parsed.number
  phoneMode.value = true
  return true
}

/** 根据输入更新标识符，保留用户正在输入的显示格式 */
function input(event: Event) {
  raw.value = (event.target as HTMLInputElement).value
  if (!adoptCallingCode(raw.value)) phoneMode.value = isPhone.value
  if (!isPhone.value) selector.close(false)
  publish()
}

/** 在输入完成后，提供一个完整的国家号码及其区号 */
function settle() {
  if (!nationalPhone(raw.value)) return
  phoneMode.value = true
  rememberRegion()
}

/** 将键盘焦点移动到标识符字段 */
function focus() {
  field.value?.focus()
}
/** 允许拥有该表单将焦点移动到标识符字段 */
defineExpose({ focus })

/** 选择一个国家或地区并更新区号 */
function choose(value: string) {
  region.value = value
  rememberRegion()
  selector.close()
  publish()
}

/** 打开调用代码搜索或关闭当前选择 */
async function toggle() {
  if (!open.value) search.value = ''
  await selector.toggle()
}

watch(
  model,
  (value) => {
    if (value === identifier.value) return
    if (adoptCallingCode(value)) return
    raw.value = value
    phoneMode.value = false
  },
  { immediate: true },
)
</script>
<template>
  <div
    :ref="selector.root"
    class="field relative"
    @keydown.esc="selector.escape"
    @keydown="selector.move"
  >
    <label :for="inputID">{{ label }}</label>
    <div class="identifier-row" :class="{ 'identifier-row-phone': isPhone }">
      <div
        v-if="selected"
        class="calling-code-slot"
        :class="{ 'calling-code-visible': isPhone }"
        :inert="!isPhone"
        :aria-hidden="!isPhone"
      >
        <button
          :ref="selector.trigger"
          type="button"
          class="btn btn-outline h-12 w-[96px] border-base-300 px-3 font-normal"
          :aria-label="t('ui.country_or_region_calling_code')"
          :aria-expanded="open"
          :aria-controls="open ? optionsID : undefined"
          aria-haspopup="dialog"
          @click="toggle"
        >
          +{{ selected.dial }} <span aria-hidden="true">⌄</span>
        </button>
      </div>
      <input
        :id="inputID"
        ref="field"
        :value="raw"
        name="identifier"
        class="input min-w-0 flex-1"
        type="text"
        :autocomplete="autocomplete"
        spellcheck="false"
        :aria-label="label"
        :placeholder="placeholder"
        required
        maxlength="254"
        inputmode="text"
        @input="input"
        @blur="settle"
      />
    </div>
    <Transition name="picker" @before-leave="(el) => el.setAttribute('inert', '')">
      <div
        v-if="open"
        :id="optionsID"
        role="dialog"
        :aria-label="t('ui.choose_a_country_or_region')"
        class="absolute left-0 top-full z-40 mt-2 w-full min-w-64 rounded-xl border border-base-300 bg-base-100 p-2 shadow-xl"
      >
        <input
          ref="searchInput"
          v-model="search"
          type="search"
          class="input mb-2 w-full"
          :aria-label="t('ui.search_country_region_or_calling_code')"
          :placeholder="t('ui.search_country_region_or_calling_code')"
        />
        <div class="max-h-64 overflow-y-auto">
          <button
            v-for="country in countries"
            :key="country.region"
            type="button"
            data-selector-option
            class="flex w-full justify-between gap-3 rounded-lg px-3 py-2.5 text-left text-sm hover:bg-base-200 focus-visible:bg-base-200"
            :aria-current="country.region === region ? 'true' : undefined"
            @click="choose(country.region)"
          >
            <span>{{ names.of(country.region) }}</span
            ><span class="muted">+{{ country.dial }}</span>
          </button>
          <p v-if="!countries.length" class="p-3 text-sm muted">
            {{ t('ui.no_matching_country_or_region') }}
          </p>
        </div>
      </div>
    </Transition>
  </div>
</template>

<style scoped>
.identifier-row {
  display: grid;
  grid-template-columns: 0px minmax(0, 1fr);
  transition: grid-template-columns 200ms cubic-bezier(0.2, 0.8, 0.2, 1);
}
.identifier-row-phone {
  grid-template-columns: 104px minmax(0, 1fr);
}
.calling-code-slot {
  min-width: 0;
  overflow: hidden;
  opacity: 0;
  transform: translateX(-6px);
  transition:
    opacity 160ms ease,
    transform 200ms cubic-bezier(0.2, 0.8, 0.2, 1);
}
.calling-code-visible {
  opacity: 1;
  transform: translateX(0);
}
.picker-enter-active {
  transition:
    opacity 160ms ease,
    transform 180ms cubic-bezier(0.2, 0.8, 0.2, 1);
}
.picker-leave-active {
  transition:
    opacity 120ms ease,
    transform 140ms ease;
  pointer-events: none;
}
.picker-enter-from,
.picker-leave-to {
  opacity: 0;
  transform: translateY(-5px) scale(0.985);
}
.picker-enter-active,
.picker-leave-active {
  transform-origin: top left;
}
@media (prefers-reduced-motion: reduce) {
  .identifier-row,
  .calling-code-slot,
  .picker-enter-active,
  .picker-leave-active {
    transition: none;
  }
  .calling-code-slot,
  .picker-enter-from,
  .picker-leave-to {
    transform: none;
  }
}
</style>
