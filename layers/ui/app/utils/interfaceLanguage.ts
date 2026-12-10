import { normaliseLocale, preferredLocale, type Locale } from '../i18n/runtime'

/** InterfaceLanguageSources 列出了选择界面语言的输入 */
export interface InterfaceLanguageSources {
  /** 在此浏览器中保存用户选择的语言 */
  explicit: Locale | null
  /** 保存以空格分隔的 OIDC `ui_locales`信息，用于记录初始请求的相关信息 */
  hint: string | null
  /** 按用户的偏好顺序列出浏览器语言 */
  browser: readonly string[]
  /** 在接口转换为该实例时，保持默认设置 */
  instance: Locale | null
}

/** 根据用户的选择、请求、浏览器和实例来选定界面语言 */
export function interfaceLocale(sources: InterfaceLanguageSources): Locale {
  const browser = sources.browser.map(normaliseLocale).find((locale) => locale !== null)
  return sources.explicit ?? preferredLocale(sources.hint) ?? browser ?? sources.instance ?? 'zh-CN'
}

/** 设置请求语言，使服务器消息和回退模板使用界面语言 */
export function requestLanguages(
  locale: Locale,
  preferences: readonly string[],
  instance: Locale | null,
): string[] {
  const others = preferences.filter((tag) => tag !== locale).slice(0, 9)
  const foreign = others.findIndex((tag) => (normaliseLocale(tag) ?? locale) !== locale)
  const lead = locale !== instance ? 0 : foreign < 0 ? others.length : foreign
  return [...others.slice(0, lead), locale, ...others.slice(lead)]
}

/** 验证请求语言顺序，并生成一个带权重的`Accept-Language`值 */
export function requestLanguageHeader(
  locale: Locale,
  preferences: readonly string[],
  instance: Locale | null,
): string {
  return requestLanguages(locale, preferences, instance)
    .map((tag, index) => (index ? `${tag};q=${(1 - index * 0.1).toFixed(1)}` : tag))
    .join(', ')
}
