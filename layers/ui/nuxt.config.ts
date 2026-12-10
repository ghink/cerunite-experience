import tailwindcss from '@tailwindcss/vite'
import { fileURLToPath } from 'node:url'

/** 配置共享接口层及其浏览器默认值 */
export default defineNuxtConfig({
  ssr: false,
  spaLoadingTemplate: fileURLToPath(new URL('./app/spa-loading-template.html', import.meta.url)),
  compatibilityDate: '2026-10-24',
  devtools: { enabled: false },
  css: [fileURLToPath(new URL('./app/assets/main.css', import.meta.url))],
  vite: { plugins: [tailwindcss()] },
  runtimeConfig: { public: { apiBase: 'http://localhost:8080' } },
  app: {
    head: {
      htmlAttrs: { lang: 'zh-CN', 'data-theme': 'cerunite' },
      title: '',
      script: [{ src: '/theme-init.js', tagPosition: 'head', tagPriority: 'critical' }],
      meta: [
        { name: 'theme-color', content: '#0d6668' },
        { name: 'referrer', content: 'strict-origin-when-cross-origin' },
      ],
    },
  },
  typescript: { strict: true },
})
