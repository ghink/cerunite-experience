/** 将主题偏好设置应用于文档和浏览器标签 */
export default defineNuxtPlugin({
  name: 'theme',
  enforce: 'pre',
  /** 初始化组件状态 */
  setup() {
    const { preference, resolved } = useTheme()
    useHead(() => ({
      htmlAttrs: {
        'data-theme': resolved.value === 'dark' ? 'cerunite-dark' : 'cerunite',
        'data-theme-mode': preference.value,
      },
      meta: [{ name: 'theme-color', content: resolved.value === 'dark' ? '#141d20' : '#f5f7f7' }],
    }))
  },
})
