import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import * as vue from 'vue'
import { loadSource } from './interaction-harness.mjs'

const require = createRequire(import.meta.url)
const catalogue = require('../layers/ui/app/i18n/en.json')
const runtime = loadSource('layers/ui/app/i18n/runtime.ts', {}, undefined, false, {
  './en.json': { default: catalogue },
  './zh-CN.json': { default: require('../layers/ui/app/i18n/zh-CN.json') },
})
const languages = loadSource('layers/ui/app/utils/interfaceLanguage.ts', {}, undefined, false, {
  '../i18n/runtime': runtime,
})

test('both profile disclosures name the optional details shared at consent', () => {
  const key = 'ui.nickname_avatar_and_profile_information'
  assert.match(catalogue[key], /date of birth, gender, time zone/)
  assert.match(require('../layers/ui/app/i18n/zh-CN.json')[key], /生日、性别、时区/)
})

test('the consent creation date is labelled as the first approval in both languages', () => {
  const key = 'ui.authorised_on_0'
  assert.equal(catalogue[key], 'First authorised on {0}')
  assert.equal(require('../layers/ui/app/i18n/zh-CN.json')[key], '首次授权于 {0}')
})

/** 根据后端中`Accept-Language`字段的值来选择服务器消息语言 */
function negotiated(header) {
  let best = null
  let quality = -1
  for (const part of header.split(',')) {
    const [tag, weight] = part.trim().split(';q=')
    const locale = runtime.normaliseLocale(tag)
    const q = weight === undefined ? 1 : Number(weight)
    if (locale && q > 0 && q > quality) [best, quality] = [locale, q]
  }
  return best
}

/** 按发送顺序解析加权头部的语言标签 */
function sentTags(header) {
  return header.split(',').map((part) => part.trim().split(';')[0])
}

test('the interface language follows the explicit choice, the request, the browser, then the instance', () => {
  const sources = { explicit: 'en', hint: 'zh-CN', browser: ['zh-CN'], instance: 'zh-CN' }
  assert.equal(languages.interfaceLocale(sources), 'en')
  assert.equal(languages.interfaceLocale({ ...sources, explicit: null, hint: 'fr en' }), 'en')

  // 浏览器语言优先于实例的默认语言；第一个翻译的优先生效
  const visitor = { explicit: null, hint: null, browser: ['en-US', 'en'], instance: 'zh-CN' }
  assert.equal(languages.interfaceLocale(visitor), 'en')
  assert.equal(languages.interfaceLocale({ ...visitor, browser: ['fr', 'zh-TW', 'en'] }), 'zh-CN')
  assert.equal(
    languages.interfaceLocale({ ...visitor, browser: ['zh-CN'], instance: 'en' }),
    'zh-CN',
  )

  // 该实例默认设置仅在没有翻译浏览器语言的情况下适用
  assert.equal(languages.interfaceLocale({ ...visitor, browser: ['ja'], instance: 'en' }), 'en')
  assert.equal(languages.interfaceLocale({ ...visitor, browser: [], instance: null }), 'zh-CN')
})

test('server messages follow the interface language for every request order', () => {
  const scenarios = [
    ['zh-CN', ['en-US', 'en', 'zh-CN'], 'zh-CN'],
    ['en', ['zh-CN', 'en'], 'en'],
    ['en', ['zh-CN', 'zh', 'en'], 'zh-CN'],
    ['en', ['ja', 'en'], 'zh-CN'],
    ['zh-CN', ['fr', 'en-GB', 'zh-CN'], 'zh-CN'],
    ['zh-CN', ['ja', 'zh-CN'], 'zh-CN'],
    ['en', ['en'], null],
  ]

  for (const [locale, preferences, instance] of scenarios) {
    const header = languages.requestLanguageHeader(locale, preferences, instance)
    assert.equal(negotiated(header), locale, header)
    assert.ok(sentTags(header)[0] === locale || locale === instance, header)
  }
})

test('the interface language leads unless the instance default already matches it', () => {
  assert.equal(
    languages.requestLanguageHeader('zh-CN', ['en-US', 'en', 'zh-CN'], 'en'),
    'zh-CN, en-US;q=0.9, en;q=0.8',
  )
  assert.equal(languages.requestLanguageHeader('en', ['ja', 'en'], 'zh-CN'), 'en, ja;q=0.9')

  // 无需接口翻译的语言仍保持其原始模板的可访问性
  assert.equal(
    languages.requestLanguageHeader('zh-CN', ['ja', 'zh-CN'], 'zh-CN'),
    'ja, zh-CN;q=0.9',
  )
  assert.equal(
    languages.requestLanguageHeader('zh-CN', ['zh-TW', 'fr', 'en', 'zh-CN'], 'zh-CN'),
    'zh-TW, fr;q=0.9, zh-CN;q=0.8, en;q=0.7',
  )
})

test('the request language list stays within ten weighted entries', () => {
  const many = Array.from({ length: 14 }, (_, index) => `x-lang${index}`)
  const header = languages.requestLanguageHeader('en', many, 'en')
  const tags = sentTags(header)

  assert.equal(tags.length, 10)
  assert.equal(tags.at(-1), 'en')
  assert.match(header, /;q=0\.1$/)
})

/** 提供公共配置，其加载会公开实例的默认值 */
function publicConfig(instance) {
  const data = vue.ref(null)
  /** 发布测试数据配置 */
  async function load() {
    data.value = { default_locale: instance }
    await vue.nextTick()
  }
  return { data, status: vue.ref('loading'), load }
}

/** 为浏览器提供本地化插件读取的对象 */
function browserGlobals(stored, browser, search) {
  /** 读取存储的界面语言 */
  function getItem() {
    return stored
  }
  return {
    localStorage: { getItem },
    window: { location: { href: `https://account.example.test/login${search}` } },
    navigator: { languages: browser, language: browser[0] },
  }
}

/** 运行本地化插件，并在配置加载前后报告语言设置的变化 */
async function startLocale({ stored = null, browser, search = '', instance }) {
  const imports = { vue, '../i18n/runtime': runtime }
  const state = loadSource('layers/ui/app/composables/useLocale.ts', {}, undefined, false, imports)
  const config = publicConfig(instance)
  const globals = {
    ...vue,
    ...languages,
    ...state,
    ...browserGlobals(stored, browser, search),
    /** 提供公共配置测试数据 */
    usePublicConfig: () => config,
    /** 解包插件定义 */
    defineNuxtPlugin: (setup) => setup,
    /** 提供测试数据品牌 */
    useBranding: () => ({ name: vue.ref('Fixture'), favicon: vue.ref('/favicon.svg') }),
    /** 忽略文档元数据 */
    useHead() {},
  }

  const plugin = loadSource('layers/ui/app/plugins/locale.client.ts', globals, undefined, false, {
    ...imports,
    '../composables/useLocale': state,
  }).default
  const starting = plugin()
  const before = state.useLocale().locale.value
  await starting
  return { before, after: state.useLocale().locale.value, state: state.useLocale() }
}

test('the instance default no longer replaces a translated browser language', async () => {
  const english = await startLocale({ browser: ['en-US', 'en'], instance: 'zh-CN' })
  assert.deepEqual([english.before, english.after], ['en', 'en'])
  assert.equal(english.state.instanceLocale.value, 'zh-CN')

  const chinese = await startLocale({ browser: ['zh-CN'], instance: 'en' })
  assert.deepEqual([chinese.before, chinese.after], ['zh-CN', 'zh-CN'])

  const japanese = await startLocale({ browser: ['ja'], instance: 'en' })
  assert.deepEqual([japanese.before, japanese.after], ['zh-CN', 'en'])
})

test('a stored choice and a request hint keep their precedence when the application starts', async () => {
  const stored = await startLocale({ stored: 'en', browser: ['zh-CN'], instance: 'zh-CN' })
  assert.equal(stored.after, 'en')
  assert.equal(stored.state.explicitLocale.value, 'en')

  const hinted = await startLocale({
    browser: ['zh-CN'],
    search: '?ui_locales=fr%20en',
    instance: 'zh-CN',
  })
  assert.equal(hinted.after, 'en')
  assert.equal(hinted.state.explicitLocale.value, null)
})

/** 加载 SDK 绑定，并记录一个应用的客户端和请求 */
function sdkWorkspace(locale, instanceLocale, binding = {}) {
  const app = {}
  const calls = []
  let clients = 0

  /** 捕获 SDK 构建时使用的选项 */
  class CeruniteAPI {
    /** 记录 SDK 选项 */
    constructor(value) {
      this.options = value
      clients++
    }
    /** 记录此操作的选项 */
    call(operation, options) {
      calls.push({ operation, ...options })
    }
  }
  /** 提供与界面不一致的浏览器内容偏好设置 */
  function preferences() {
    return ['en-US', 'en', 'zh-CN']
  }

  const globals = {
    ...languages,
    CeruniteAPI: binding.client ?? CeruniteAPI,
    browserClients: new WeakMap(),
    /** 标识拥有其 SDK 客户端的测试数据应用 */
    useNuxtApp: () => app,
    /** 提供测试数据接口语言状态 */
    useLocale: () => ({ locale, instanceLocale }),
    /** 提供测试数据偏好设置 */
    useContentText: (route) => ({
      /** 选择请求目标的内容偏好设置 */
      preferences: () => (route?.query.ui_locales ? [route.query.ui_locales] : preferences()),
    }),
    /** 提供测试数据 API 地址 */
    useRuntimeConfig: () => ({ public: { apiBase: binding.origin ?? 'http://localhost:8080' } }),
    /** 提供空会话令牌 */
    useState: () => vue.ref(''),
  }

  return {
    ...loadSource('layers/ui/app/composables/useApi.ts', globals, [
      'useCeruniteAPI',
      'useBrowserClient',
    ]),
    calls,
    /** 报告 Nuxt 创建了多少个 SDK 客户端 */
    clients: () => clients,
  }
}

test('the static application uses the SDK loopback policy for its configured origin', () => {
  const sdk = require('@cerunite/sdk/api')
  for (const origin of [
    'http://localhost',
    'http://127.0.0.1:8080',
    'http://[::1]:8080',
    'https://api.example.test',
    'http://api.example.test',
  ]) {
    const app = sdkWorkspace(vue.ref('en'), vue.ref(null), { client: sdk.CeruniteAPI, origin })
    if (origin === 'http://api.example.test') {
      assert.throws(
        () => app.useCeruniteAPI('account'),
        (error) => error.is(sdk.ErrApiInput),
      )
    } else {
      assert.doesNotThrow(() => app.useCeruniteAPI('account'))
    }
  }
})

test('API requests send the interface language ahead of the content preferences', () => {
  const locale = vue.ref('zh-CN')
  const { useCeruniteAPI, calls } = sdkWorkspace(locale, vue.ref('en'))
  const account = useCeruniteAPI('account')

  account.call('getAuthSession')
  assert.equal(calls[0].language, 'zh-CN, en-US;q=0.9, en;q=0.8')
  locale.value = 'en'
  account.call('getAuthSession')
  assert.equal(calls[1].language, 'en-US, en;q=0.9, zh-CN;q=0.8')
})

test('one SDK client receives each navigation language and selected audience separately', () => {
  const { useCeruniteAPI, calls, clients } = sdkWorkspace(vue.ref('en'), vue.ref(null))
  useCeruniteAPI('account').call('getAuthSession')
  useCeruniteAPI('admin', { path: '/admin/users', query: { ui_locales: 'fr-FR' } }).call(
    'getAdminUsers',
  )
  useCeruniteAPI(undefined, { path: '/admin', query: { ui_locales: 'de-DE' } }).call(
    'postAdminAuthElevate',
  )
  assert.equal(clients(), 1)
  assert.equal(calls[0].audience, 'account')
  assert.equal(calls[1].audience, 'admin')
  assert.match(calls[1].language, /fr-FR/)
  assert.equal(calls[2].audience, undefined)
  assert.match(calls[2].language, /de-DE/)
})
