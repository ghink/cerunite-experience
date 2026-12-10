import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as vue from 'vue'
import { CeruniteAPI } from '@cerunite/sdk/api'
import { loadSource } from './interaction-harness.mjs'
import { deferred } from './shell-fixtures.mjs'

const config = {
  brand_name: 'Customer brand',
  brand_name_i18n: {},
  brand_tagline_i18n: {},
  brand_logo_url: '',
  brand_logo_light_url: '',
  brand_favicon_url: '',
  brand_tagline: '',
  default_locale: 'en',
  terms_url: '',
  privacy_url: '',
  account_url: 'https://account.example.test',
  registration: true,
  email_enabled: true,
  sms_enabled: false,
  captcha: null,
  avatar_upload_enabled: false,
  password_min_length: 16,
}
/** 通过脚本化传输层加载公共配置组件，并记录其应用的品牌标识 */
function harness(fetch, browser = {}) {
  const app = { $config: { public: { apiBase: 'https://api.example.test' } } }
  const states = new Map()
  const brands = []
  const failures = []

  const { usePublicConfig } = loadSource('layers/ui/app/composables/usePublicConfig.ts', {
    ...browser,
    /** 共享此测试数据应用中的所有状态值 */
    useState(key, initial) {
      if (!states.has(key)) states.set(key, { value: initial() })
      return states.get(key)
    },
    /** 标识测试数据应用 */
    useNuxtApp: () => app,
    /** 使用脚本化传输方式读取公共配置 */
    useCeruniteAPI: () => new CeruniteAPI({ baseURL: 'https://api.example.test', fetch }),

    /** 收集读者使用的品牌 */
    useBranding: () => ({
      /** 记录应用的品牌配置 */
      apply: (value) => brands.push(value),
    }),
    /** 记录配置边界报告的每个失败情况 */
    reportInterfaceFailure: (_failure, boundary) => failures.push(boundary),
  })
  return { state: usePublicConfig(), consumer: usePublicConfig(), brands, failures }
}
/** 构建传输层响应，其主体是一个 API 封装 */
const response = (data = config, ok = true, code = 200) =>
  Response.json({ code, data }, { status: ok ? 200 : 400 })

test('only an active installer on the configured API redirects the account site', async () => {
  for (const required of [false, true]) {
    const destinations = []
    const browser = {
      window: {
        location: {
          /** 记录安装检查所选择的站点 */
          replace: (url) => destinations.push(url.href),
        },
      },
      /** 公开 API 尚不可用时，由安装服务单独响应安装探测 */
      fetch(url, options) {
        assert.equal(url.href, 'https://api.example.test/setup/status')
        assert.equal(options.credentials, 'omit')
        assert.equal(options.redirect, 'error')
        return Response.json({ installation_required: required, url: 'https://other.example.test' })
      },
    }

    const { state } = harness(() => response(null, false), browser)
    await state.load()
    assert.deepEqual(destinations, required ? ['https://api.example.test/setup'] : [])
  }
})

test('startup stays closed until the public JSON arrives, without credential or cache reuse', async () => {
  let resolve
  const pending = new Promise((done) => {
    resolve = done
  })
  const requests = []
  const { state, brands } = harness((...request) => {
    requests.push(request)
    return pending
  })

  const loading = state.load()
  assert.equal(state.status.value, 'loading')
  assert.equal(state.data.value, null)
  assert.deepEqual(brands, [])
  assert.equal(requests[0][0], 'https://api.example.test/api/v1/public/config')
  assert.equal(requests[0][1].credentials, 'omit')
  assert.equal(requests[0][1].cache, 'no-store')
  assert.equal(requests[0][1].headers.Accept, 'application/json')
  resolve(response())
  await loading
  assert.equal(state.status.value, 'ready')
  assert.deepEqual(state.data.value, config)
  assert.deepEqual(brands, [config])
})

test('an application section reuses bootstrapped settings and shares an explicit refresh', async () => {
  const pending = deferred()
  const updated = { ...config, brand_name: 'Updated brand' }
  let requests = 0
  const { state, consumer, brands } = harness(() => {
    requests += 1
    return requests === 1 ? response() : pending.promise
  })

  await state.load()
  assert.deepEqual(await consumer.read(), config)
  assert.equal(requests, 1)
  const first = consumer.read(true)
  const second = state.read(true)
  assert.equal(state.status.value, 'ready')
  assert.deepEqual(state.data.value, config)
  assert.equal(requests, 2)

  pending.resolve(response(updated))
  assert.deepEqual(await Promise.all([first, second]), [updated, updated])
  assert.deepEqual(state.data.value, updated)
  assert.deepEqual(brands, [config, updated])
})

test('an accepted settings change supersedes a public configuration read already in flight', async () => {
  for (const outcome of ['success', 'failure']) {
    const previous = deferred()
    const updated = { ...config, registration: false }
    let requests = 0
    const { state, consumer, brands, failures } = harness(() => {
      requests += 1
      return requests === 1 ? previous.promise : response(updated)
    })

    const obsolete = state.load()
    consumer.invalidate()
    if (outcome === 'success') previous.resolve(response())
    else {
      await consumer.load()
      previous.reject(new TypeError('connection interrupted'))
    }
    await obsolete
    assert.equal(requests, 2)
    assert.deepEqual(state.data.value, updated)
    assert.equal(state.status.value, 'ready')
    assert.deepEqual(brands, [updated])
    assert.deepEqual(failures, [])
  }
})

test('network, HTTP, envelope and incomplete configuration errors cannot open the page; retry can recover', async () => {
  for (const failure of [
    () => Promise.reject(new TypeError('offline')),
    () => response(config, false),
    () => response(config, true, 500),
    () => new Response('not JSON'),
    () => response({ ...config, brand_name: '' }),
    () => response({ ...config, captcha: undefined }),
    () => response({ ...config, password_min_length: undefined }),
  ]) {
    let fetch = failure
    const { state, brands } = harness((...args) => fetch(...args))
    await state.load()
    assert.equal(state.status.value, 'error')
    assert.equal(state.data.value, null)
    assert.deepEqual(brands, [])

    fetch = () => response()
    await state.load()
    assert.equal(state.status.value, 'ready')
    assert.deepEqual(state.data.value, config)
    assert.deepEqual(brands, [config])
  }
})

test('CAPTCHA config accepts either provider and rejects partial or unknown providers', async () => {
  for (const provider of ['turnstile', 'geetest']) {
    const h = harness(() => response({ ...config, captcha: { provider, public_key: 'public-id' } }))
    await h.state.load()
    assert.equal(h.state.status.value, 'ready')
  }
  for (const captcha of [
    { provider: 'unknown', public_key: 'id' },
    { provider: 'geetest', public_key: '' },
    { provider: 'turnstile' },
    false,
  ]) {
    const h = harness(() => response({ ...config, captcha }))
    await h.state.load()
    assert.equal(h.state.status.value, 'error')
  }
})

/** 加载一个具有一个共享状态以及内容文本的品牌可组合组件，该内容文本显示默认值 */
function brandingOf(stored) {
  const state = vue.ref(null)
  const { useBranding } = loadSource('layers/ui/app/composables/useBranding.ts', {
    ...vue,
    /** 将品牌信息集中在一个引用中，因为共享状态会进行更新 */
    useState: (_key, initial) => {
      if (!state.value) state.value = initial()
      return state
    },
    /** 读取默认文本，无需翻译 */
    useContentText: () => ({
      /** 返回默认值 */
      text: (value) => value,
    }),
  })
  const branding = useBranding()
  branding.apply({ ...config, ...stored })
  return branding
}

test('the tab icon is the configured one, then the logo, then the product mark or an initial', () => {
  const configured = { brand_favicon_url: '/media/icon.png', brand_logo_url: '/media/logo.png' }
  assert.equal(brandingOf(configured).favicon.value, '/media/icon.png')
  assert.equal(brandingOf({ brand_logo_url: '/media/logo.png' }).favicon.value, '/media/logo.png')
  assert.equal(brandingOf({ brand_name: 'Cerunite 壹枢' }).favicon.value, '/favicon.svg')

  const drawn = decodeURIComponent(brandingOf({ brand_name: '<Shop>' }).favicon.value)
  assert.match(drawn, /^data:image\/svg\+xml,<svg /)
  assert.match(drawn, />&lt;<\/text><\/svg>$/)

  const absent = brandingOf({ brand_name_i18n: null, brand_tagline_i18n: null })
  assert.deepEqual(absent.branding.value.brand_name_i18n, {})
  assert.equal(absent.name.value, 'Customer brand')
})

/** 完成对测试数据实例的注销操作，并报告浏览器被发送到了哪里 */
async function logoutDestination(result) {
  const visited = []
  const { finishLogout } = loadSource('layers/ui/app/composables/useLogoutNavigation.ts', {
    /** 为测试数据实例命名 */
    useRuntimeConfig: () => ({ public: { apiBase: 'https://api.example.test' } }),
    /** 记录应用内的导航 */
    navigateTo: (path) => visited.push(path),
    window: {
      location: {
        /** 记录离开应用的导航行为 */
        assign: (address) => visited.push(address),
      },
    },
  })
  await finishLogout(result)
  return visited
}

test('logout follows only the completion page of this instance carrying exactly one ticket', async () => {
  const ticket = 'A'.repeat(43)
  const completion = `https://api.example.test/logout/complete?ticket=${ticket}`
  assert.deepEqual(await logoutDestination({ ok: true, logout_url: completion }), [completion])

  for (const refused of [
    undefined,
    { ok: true },
    { logout_url: 'not an address' },
    { logout_url: `https://other.example.test/logout/complete?ticket=${ticket}` },
    { logout_url: `https://api.example.test/logout/other?ticket=${ticket}` },
    { logout_url: `https://user@api.example.test/logout/complete?ticket=${ticket}` },
    { logout_url: `${completion}#fragment` },
    { logout_url: `${completion}&next=https://other.example.test` },
    { logout_url: `https://api.example.test/logout/complete?ticket=${ticket}A` },
    { logout_url: 'https://api.example.test/logout/complete' },
  ]) {
    assert.deepEqual(await logoutDestination(refused), ['/login'])
  }
})
