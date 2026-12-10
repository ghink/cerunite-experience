import { normaliseLocale, type Locale } from '../i18n/runtime'
import { localeStorageKey } from '../composables/useLocale'

/** 读取用户在此浏览器中先前选择的界面语言 */
function storedLocale(): Locale | null {
  try {
    return normaliseLocale(localStorage.getItem(localeStorageKey))
  } catch {
    // 阻止的存储意味着无法使用更早的选择
    return null
  }
}

/** 在公共配置准备就绪后，发布品牌标题和图标 */
function useBrandHead() {
  const { name, favicon } = useBranding()
  const { status } = usePublicConfig()
  /** 在页面标题后添加品牌名称 */
  function titleTemplate(title: string | undefined) {
    if (status.value !== 'ready') return ''
    return title ? `${title} · ${name.value}` : name.value
  }

  useHead(() => ({
    titleTemplate,
    link: status.value === 'ready' ? [{ key: 'brand-icon', rel: 'icon', href: favicon.value }] : [],
  }))
}

/** 应用保存的偏好设置和实例设置中的界面语言 */
export default defineNuxtPlugin(async () => {
  const { locale, explicitLocale, instanceLocale } = useLocale()
  const { data, load } = usePublicConfig()
  const hint = new URL(window.location.href).searchParams.get('ui_locales')
  const browser = navigator.languages.length ? navigator.languages : [navigator.language]
  /** 应用当前选择和实例的界面语言 */
  function apply() {
    locale.value = interfaceLocale({
      explicit: explicitLocale.value,
      hint,
      browser,
      instance: instanceLocale.value,
    })
  }

  explicitLocale.value = storedLocale()

  // 先用本地偏好和浏览器信息决定显示语言，实例配置载入后再计算一次
  apply()
  useBrandHead()
  watch(data, (value) => {
    instanceLocale.value = normaliseLocale(value?.default_locale)
    apply()
  })
  await load()
})
