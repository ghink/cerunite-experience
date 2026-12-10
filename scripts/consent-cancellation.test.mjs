import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import * as vue from 'vue'
import { loadSource } from './interaction-harness.mjs'

import { useLocale } from './shell-fixtures.mjs'

const require = createRequire(import.meta.url)

/** 执行组件操作并带有可观察的反馈 */
function feedback() {
  const busy = vue.ref(false),
    error = vue.ref(''),
    success = vue.ref('')
  /** 仅记录由主动操作返回的失败情况 */
  async function run(action) {
    if (busy.value) return
    busy.value = true
    try {
      await action()
    } catch (failure) {
      error.value = failure.message
    } finally {
      busy.value = false
    }
  }
  return { busy, error, success, run }
}

test('the MFA and normal consent branches each render a shared cancellation control', async () => {
  const { renderToString } = require('vue/server-renderer')
  for (const mfa of [true, false]) {
    // 加载一个身份验证分支的授权同意页面
    // cspell:ignore authorize
    const component = loadSource(
      'apps/account/app/pages/authorize.vue',
      {
        ...vue,
        ...loadSource('layers/ui/app/composables/useApplicationScopes.ts', { ...vue, useLocale }),
        ...loadSource('layers/ui/app/composables/useAuthNavigation.ts'),
        /** 提供授权同意页面所使用的签发方来源 */
        useRuntimeConfig: () => ({ public: { apiBase: 'https://issuer.example.test' } }),

        /** 提供测试数据接口语言 */
        useLocale: () => ({
          /** 保留测试数据翻译关键词 */
          t: (value) => value,
        }),
        /** 提供保留原语言的文本 */
        useContentText: () => ({
          /** 保留提供的内容值 */
          text: (value) => value,
        }),

        /** 提供显示的账号品牌 */
        useBranding: () => ({ name: vue.ref('Fixture') }),
        /** 忽略页面元数据 */
        definePageMeta: () => {},
        /** 忽略文档头部更新 */
        useHead: () => {},
        /** 提供已登录的测试数据账号 */
        useAccount: () => ({
          user: vue.ref({ uid: 'fixture' }),
          /** 在不改变的情况下完成会话刷新 */
          refresh: async () => ({}),
        }),
        /** 提供待处理的授权同意请求 */
        useRoute: () => ({ query: { request: 'fixture' } }),
        useFeedback: feedback,
        /** 立即评估翻译后的值 */
        useTranslated: (factory) => factory(),

        /** 为选定的分支提供授权同意的交互功能 */
        useConsentInteraction: () => ({
          interaction: vue.ref({
            authenticated: true,
            mfa_required: mfa,
            client: { name: 'Fixture', branding: {} },
            scopes: ['openid', 'profile'],
          }),
          loading: vue.ref(false),
          error: vue.ref(''),
        }),
      },
      undefined,
      true,
    ).default

    // 渲染带有占位符子组件的页面
    const app = vue.createSSRApp(component)
    for (const name of ['BrandMark', 'ApplicationIdentity', 'FormFeedback', 'AppIcon', 'NuxtLink'])
      app.component(name, {
        /** 渲染一个无用的占位元素 */
        render: () => vue.h('span'),
      })
    app.config.globalProperties.securityDestination = () => '/security'
    app.config.globalProperties.loginDestination = () => '/login'
    const html = await renderToString(app)
    if (!mfa) assert.match(html, /生日.*性别.*时区/)
    assert.equal((html.match(/取消授权/g) || []).length, 1)
    assert.match(html, /<button[^>]*>取消授权<\/button>/)
  }
})
