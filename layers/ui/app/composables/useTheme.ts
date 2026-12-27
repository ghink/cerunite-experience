import { readonly, ref } from 'vue'

/** 选择系统外观或明确的明暗主题 */
export type ThemePreference = 'system' | 'light' | 'dark'
const storageKey = 'cerunite.theme'

/** 同步浏览器外观与存储的主题偏好设置 */
export function createThemeController(browser: Window): {
  preference: Readonly<Ref<ThemePreference>>
  resolved: Readonly<Ref<'light' | 'dark'>>
  setPreference: (value: ThemePreference) => void
  /** 移除该控制器的媒体和存储监听器 */
  dispose(): void
} {
  const preference = ref<ThemePreference>('system')
  const resolved = ref<'light' | 'dark'>('light')
  const media = browser.matchMedia('(prefers-color-scheme: dark)')

  /** 规范化主题偏好 */
  function normalise(value: unknown): ThemePreference {
    return value === 'light' || value === 'dark' ? value : 'system'
  }
  /** 将解析后的主题应用于文档 */
  function apply() {
    resolved.value =
      preference.value === 'system' ? (media.matches ? 'dark' : 'light') : preference.value
    const root = browser.document.documentElement
    root.dataset.theme = resolved.value === 'dark' ? 'cerunite-dark' : 'cerunite'
    root.dataset.themeMode = preference.value
    root.style.colorScheme = resolved.value
    const doc = browser.document as Partial<Document>
    const head = doc.head
    if (head) {
      const colour = resolved.value === 'dark' ? '#141d20' : '#f5f7f7'
      let meta = head.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
      if (!meta) {
        meta = doc.createElement?.('meta') ?? null
        if (meta) {
          meta.name = 'theme-color'
          head.appendChild(meta)
        }
      }
      if (meta) meta.content = colour
    }
  }
  /** 保存并应用新选择的主题偏好设置 */
  function setPreference(value: ThemePreference) {
    preference.value = normalise(value)
    try {
      browser.localStorage.setItem(storageKey, preference.value)
    } catch {
      // 在浏览器存储不可用时，保持当前的偏好设置
    }
    apply()
  }
  /** 应用在其他标签页中更改的主题偏好设置 */
  function storageChanged(event: StorageEvent) {
    if (event.key !== storageKey && event.key !== null) return
    if (event.storageArea && event.storageArea !== browser.localStorage) return
    preference.value = normalise(event.newValue)
    apply()
  }

  try {
    preference.value = normalise(browser.localStorage.getItem(storageKey))
  } catch {
    // 阻止的存储会保留浏览器的外观偏好设置
  }
  apply()
  media.addEventListener('change', apply)
  browser.addEventListener('storage', storageChanged)
  return {
    preference: readonly(preference),
    resolved: readonly(resolved),
    setPreference,
    /** 发布已注册的监听器 */
    dispose() {
      media.removeEventListener('change', apply)
      browser.removeEventListener('storage', storageChanged)
    },
  }
}

// 在客户端导航过程中保留浏览器控制器
let theme: ReturnType<typeof createThemeController> | undefined
/** 返回当前浏览器的主题控制器 */
export function useTheme(): ReturnType<typeof createThemeController> {
  return (theme ??= createThemeController(window))
}
