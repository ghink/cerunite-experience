import type { RouteLocationNormalized } from 'vue-router'

/** 使用明确的语言选择和当前请求提示来选择作者内容 */
export function useContentText(location?: Pick<RouteLocationNormalized, 'query'>): {
  text: (base: string | undefined, translations?: Record<string, string> | null) => string
  preferences: () => string[]
} {
  const { locale, explicitLocale } = useLocale()
  const route = location ?? useRoute()

  /** 返回排序后的内容语言偏好 */
  function preferences() {
    if (explicitLocale.value) return [explicitLocale.value]
    const hints =
      typeof route.query.ui_locales === 'string' ? route.query.ui_locales.split(/\s+/) : []
    const valid = [...hints, ...navigator.languages, locale.value].flatMap((raw) => {
      try {
        return Intl.getCanonicalLocales(raw)
      } catch {
        return []
      }
    })
    return [...new Set(valid)].slice(0, 10)
  }

  /** 返回本地化的相关内容 */
  function text(base: string | undefined, translations?: Record<string, string> | null) {
    const candidates = Object.keys(translations ?? {})
      .filter((key) => translations?.[key])
      .sort()

    // 按阅读者的语言偏好逐项查找内容，命中有文本的译文后即可返回
    for (const tag of preferences()) {
      if (translations?.[tag]) return translations[tag]
      const wanted = new Intl.Locale(tag).maximize()
      const key = candidates.find((key) => {
        try {
          const candidate = new Intl.Locale(key).maximize()
          return candidate.language === wanted.language && candidate.script === wanted.script
        } catch {
          return false
        }
      })
      const translation = key && translations?.[key]
      if (translation) return translation
    }
    return base || ''
  }
  return { text, preferences }
}
