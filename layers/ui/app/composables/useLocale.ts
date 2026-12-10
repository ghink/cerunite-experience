import { ref } from 'vue'
import {
  normaliseLocale,
  translate,
  type Locale,
  type MessageKey,
  type Parameters,
} from '../i18n/runtime'

/** 为保存所选界面语言的浏览器存储条目命名 */
export const localeStorageKey = 'cerunite.locale'

// 模块状态用于此仅限客户端的应用，无论是在组件设置内还是外部
const locale = ref<Locale>('zh-CN')
const explicitLocale = ref<Locale | null>(null)
const instanceLocale = ref<Locale | null>(null)

/** 描述了 useLocale 返回的状态和操作 */
interface LocaleState {
  locale: Ref<Locale>
  explicitLocale: Ref<Locale | null>
  instanceLocale: Ref<Locale | null>
  t: (key: MessageKey, params?: Parameters) => string
  setLocale: (value: Locale) => void
}

/** 提供接口语言、其源代码及翻译文本 */
export function useLocale(): LocaleState {
  /** 返回翻译后的接口文本 */
  function t(key: MessageKey, params?: Parameters) {
    return translate(locale.value, key, params)
  }
  /** 原子性切换界面语言 */
  function setLocale(value: Locale) {
    if (!normaliseLocale(value)) return
    explicitLocale.value = value
    try {
      localStorage.setItem(localeStorageKey, value)
    } catch {
      // 阻止的存储仅保留本次访问的选择
    }
    locale.value = value
  }
  return { locale, explicitLocale, instanceLocale, t, setLocale }
}
