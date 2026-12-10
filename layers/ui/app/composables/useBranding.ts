import type { PublicConfig } from '@cerunite/sdk/api'

/** 品牌管理从公共配置中选择实例名称、标语和插图 */
export type Branding = Pick<
  PublicConfig,
  | 'brand_name'
  | 'brand_name_i18n'
  | 'brand_tagline_i18n'
  | 'brand_logo_url'
  | 'brand_logo_light_url'
  | 'brand_favicon_url'
  | 'brand_tagline'
>

/** 从名称的第一个字符中绘制一个标签页图标 */
function initialIcon(name: string) {
  const escapes: Record<string, string> = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&apos;',
  }
  const initial = (Array.from(name)[0] || '').replace(/[&<>"']/g, (c) => escapes[c] ?? c)
  const text = `<text x="20" y="27" text-anchor="middle" font-family="sans-serif" font-size="24" fill="white">${initial}</text>`
  const shape = '<rect width="40" height="40" rx="10" fill="#0d6668"/>'
  const image = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40">${shape}${text}</svg>`

  return 'data:image/svg+xml,' + encodeURIComponent(image)
}

/** 描述了 useBranding 返回的状态和操作 */
interface BrandingState {
  branding: Ref<Branding>
  name: ComputedRef<string>
  tagline: ComputedRef<string>
  favicon: ComputedRef<string>
  apply: (value: Branding) => void
}

/** 负责存储实例的品牌信息，并从中派生出本地化的名称、标语和标签图标 */
export function useBranding(): BrandingState {
  const branding = useState<Branding>('branding', () => ({
    brand_name: '',
    brand_name_i18n: {},
    brand_tagline_i18n: {},
    brand_logo_url: '',
    brand_logo_light_url: '',
    brand_favicon_url: '',
    brand_tagline: '',
  }))
  const { text } = useContentText()
  const name = computed(() => text(branding.value.brand_name, branding.value.brand_name_i18n))
  const tagline = computed(() =>
    text(branding.value.brand_tagline, branding.value.brand_tagline_i18n),
  )

  const favicon = computed(() => {
    const configured = branding.value.brand_favicon_url || branding.value.brand_logo_url
    if (configured) return configured
    if (name.value === 'Cerunite 壹枢') return '/favicon.svg'
    return initialIcon(name.value)
  })

  /** 将品牌名称替换为公共配置或存储配置中的值 */
  function apply(value: Branding) {
    branding.value = {
      brand_name: value.brand_name,
      brand_name_i18n: value.brand_name_i18n ?? {},
      brand_tagline_i18n: value.brand_tagline_i18n ?? {},
      brand_logo_url: value.brand_logo_url || '',
      brand_logo_light_url: value.brand_logo_light_url || '',
      brand_favicon_url: value.brand_favicon_url || '',
      brand_tagline: value.brand_tagline || '',
    }
  }
  return { branding, name, tagline, favicon, apply }
}
