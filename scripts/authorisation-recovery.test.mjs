// cspell:ignore authorize
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import * as vue from 'vue'
import { loadSource, mountSetup } from './interaction-harness.mjs'
import {
  accountSession,
  consentPage,
  linkStandIn,
  pageHelpers,
  renderMarkup,
  standIn,
  textStandIn,
  useLocale,
} from './shell-fixtures.mjs'

const require = createRequire(import.meta.url)
const { ApiError, ErrApiRejected } = require('@cerunite/sdk/api')
const request = 'a'.repeat(43)
const deviceRequest = `device.${request}`

/** 构建用于测试数据请求的授权提示 */
function prompt(overrides = {}) {
  return {
    client: { client_id: 'fixture', name: 'Fixture', branding: {} },
    scopes: ['openid'],
    authenticated: true,
    reauthenticate: false,
    mfa_required: false,
    status: 'pending',
    user_code: 'BCDF-GHJK',
    ...overrides,
  }
}

/** 构建被拒绝的协议响应，并附上公开的解释 */
function rejection(status, publicMessage) {
  return new ApiError(ErrApiRejected, { status, publicMessage })
}

/** 提供一个 SDK，每次调用都会返回下一个预设的结果 */
function scriptedSdk(...outcomes) {
  const operations = []
  return {
    operations,
    /** 记录操作并将其与下一个脚本化结果关联起来 */
    async call(operation) {
      operations.push(operation)
      const outcome = outcomes.shift()
      if (outcome instanceof Error) throw outcome
      return outcome
    },
  }
}

test('authorisation sends signed-out visitors to sign in without a new history entry', async () => {
  for (const state of [{ authenticated: false }, { reauthenticate: true }]) {
    const page = consentPage('authorize', scriptedSdk(prompt(state)), request)
    try {
      await page.state.load()
      assert.deepEqual(page.navigation, [
        { location: { path: '/login', query: { request } }, options: { replace: true } },
      ])
    } finally {
      page.close()
    }
  }
})

test('a rejected consent decision re-evaluates the sign-in state', async () => {
  const sdk = scriptedSdk(
    prompt(),
    rejection(401, 'Sign in again'),
    prompt({ authenticated: false }),
  )
  const page = consentPage('authorize', sdk, request)
  try {
    await page.state.load()
    assert.deepEqual(page.navigation, [])
    await page.state.decide(true)

    assert.deepEqual(sdk.operations, [
      'getOidcInteractionById',
      'postOidcInteractionById',
      'getOidcInteractionById',
    ])
    assert.equal(page.state.error.value, 'Sign in again')
    assert.deepEqual(page.navigation, [
      { location: { path: '/login', query: { request } }, options: { replace: true } },
    ])
  } finally {
    page.close()
  }
})

test('a changed application ends the old consent prompt and directs the visitor back to the application', async () => {
  const failure = new ApiError(ErrApiRejected, {
    status: 400,
    errorCode: 'authorisation_request_expired',
    publicMessage: 'Return to the application to start again.',
  })
  const sdk = scriptedSdk(prompt(), failure)
  const page = consentPage('authorize', sdk, request)
  try {
    await page.state.load()
    await page.state.decide(true)
    assert.equal(page.state.interaction.value, null)
    assert.equal(page.state.restartRequired.value, true)
    assert.equal(page.state.error.value, failure.publicMessage)
    assert.deepEqual(sdk.operations, ['getOidcInteractionById', 'postOidcInteractionById'])
  } finally {
    page.close()
  }
})

test('sign-in and device navigation retain ordered content languages from the request', async () => {
  for (const [fields, path] of [
    [{ authenticated: false }, '/login'],
    [{ device: true }, '/device'],
  ]) {
    const sdk = scriptedSdk(prompt(fields))
    const page = consentPage('authorize', sdk, fields.device ? deviceRequest : request)
    try {
      page.route.query.ui_locales = 'fr-ca invalid_tag en'
      await page.state.load()
      assert.deepEqual(page.navigation[0].location, {
        path,
        query: { request: fields.device ? deviceRequest : request, ui_locales: 'fr-CA en' },
      })
      assert.deepEqual(sdk.operations, fields.device ? [] : ['getOidcInteractionById'])
    } finally {
      page.close()
    }
  }
})

test('a committed browser decision resumes at the issuer after a lost response', async () => {
  for (const accept of [true, false]) {
    const consumed = new ApiError(ErrApiRejected, {
      status: 400,
      errorCode: 'interaction_consumed',
    })
    const sdk = scriptedSdk(prompt(), new Error('response unavailable'), consumed)
    const page = consentPage('authorize', sdk, request)
    try {
      await page.state.load()
      await page.state.decide(accept)

      // 重新执行已保存的决策，避免重复发布
      assert.deepEqual(page.navigation, [
        { external: `https://issuer.example.test/oidc/resume?request=${request}` },
      ])
      assert.equal(
        sdk.operations.filter((operation) => operation === 'postOidcInteractionById').length,
        1,
      )
    } finally {
      page.close()
    }
  }
})

test('an expired authorisation request can be retried and keeps no stale decision error', async () => {
  const sdk = scriptedSdk(
    prompt(),
    rejection(400, 'Request rejected'),
    rejection(400, 'Authorisation request expired'),
    prompt(),
  )
  const page = consentPage('authorize', sdk, request)
  try {
    await page.state.load()
    assert.equal(page.state.failed.value, false)
    await page.state.decide(true)
    assert.equal(page.state.failed.value, true)
    assert.equal(page.state.error.value, 'Authorisation request expired')

    await page.state.retry()
    assert.equal(page.state.failed.value, false)
    assert.equal(page.state.error.value, '')
    assert.equal(page.state.interaction.value.client.client_id, 'fixture')
  } finally {
    page.close()
  }
})

test('retry after reopening a consumed consent request continues the recorded decision', async () => {
  const consumed = new ApiError(ErrApiRejected, { status: 400, errorCode: 'interaction_consumed' })
  const page = consentPage('authorize', scriptedSdk(consumed, consumed), request)
  try {
    await page.state.load()
    assert.deepEqual(page.navigation, [])
    await page.state.retry()
    assert.deepEqual(page.navigation, [
      { external: `https://issuer.example.test/oidc/resume?request=${request}` },
    ])
  } finally {
    page.close()
  }
})

test('an invalid continuation dismisses the stale consent prompt and checks the server decision again', async () => {
  for (const address of ['/relative', 'https://[', 'http://application.example.test/callback']) {
    const sdk = scriptedSdk(
      prompt(),
      { redirect_uri: address },
      rejection(400, 'Interaction already used'),
    )
    const page = consentPage('authorize', sdk, request)

    try {
      await page.state.load()
      await page.state.decide(true)
      assert.equal(page.state.mutationError.value, 'return target invalid')
      assert.equal(page.state.error.value, 'Interaction already used')
      assert.equal(page.state.interaction.value, null)
      assert.deepEqual(page.navigation, [])
      assert.deepEqual(sdk.operations, [
        'getOidcInteractionById',
        'postOidcInteractionById',
        'getOidcInteractionById',
      ])
    } finally {
      page.close()
    }
  }
})

/** 为在访客已注销时读取失败的请求提供页面状态信息 */
function failedRead() {
  /** 不进行任何修改 */
  async function run() {}
  const idle = { busy: vue.ref(false), error: vue.ref(''), run }
  const read = {
    interaction: vue.ref(null),
    loading: vue.ref(false),
    error: vue.ref('Authorisation request expired'),
  }
  const visitor = accountSession(null, null)

  return {
    ...pageHelpers(),
    /** 提供已注销的访客 */
    useAccount: () => visitor,
    /** 读取过期的测试数据请求 */
    useRoute: () => ({ query: { request } }),
    /** 提供闲置的写操作反馈 */
    useFeedback: () => idle,
    /** 提供失败的请求内容 */
    useConsentInteraction: () => read,
  }
}

test('the failed authorisation view offers retry and the account centre without consent text', async () => {
  const failure = loadSource(
    'layers/ui/app/components/InteractionFailure.vue',
    { ...vue, useLocale },
    undefined,
    true,
  ).default

  const html = await renderMarkup(
    'apps/account/app/pages/authorize.vue',
    failedRead(),
    {},
    {
      InteractionFailure: failure,
      FormFeedback: textStandIn('p', 'error'),
      NuxtLink: linkStandIn(),
      BrandMark: standIn('span'),
      ApplicationIdentity: standIn('span'),
      AppIcon: standIn('span'),
    },
  )

  assert.match(html, /Authorisation request expired/)
  assert.match(html, /<button[^>]*>.*重试<\/button>/)
  assert.match(html, /<a[^>]*href="\/"[^>]*>前往账号中心<\/a>/)
  assert.doesNotMatch(html, /希望使用你的/)
  assert.doesNotMatch(html, /同意并继续/)
})

test('a failed device request offers retry and a return to the code form', async () => {
  const sdk = scriptedSdk(rejection(400, 'Authorisation request expired'), prompt({ device: true }))
  const page = consentPage('device', sdk, deviceRequest)
  try {
    await page.state.load()
    assert.equal(page.state.failed.value, true)
    await page.state.enterAnotherCode()
    assert.deepEqual(page.navigation, [{ location: '/device', options: { replace: true } }])

    await page.state.retry()
    assert.equal(page.state.failed.value, false)
    assert.equal(page.state.interaction.value.user_code, 'BCDF-GHJK')
  } finally {
    page.close()
  }

  const form = consentPage('device', scriptedSdk(rejection(400, 'Unknown code')))
  try {
    form.state.code.value = 'BCDF-GHJK'
    await form.state.claim()
    assert.equal(form.state.error.value, 'Unknown code')
    assert.equal(form.state.failed.value, false)
  } finally {
    form.close()
  }
})

test('an expired device interaction asks for another code without repeating the read', async () => {
  const expired = new ApiError(ErrApiRejected, {
    status: 400,
    errorCode: 'device_authorisation_expired',
  })
  const sdk = scriptedSdk(prompt({ device: true }), expired)
  const page = consentPage('device', sdk, deviceRequest)
  try {
    await page.state.load()
    await page.state.decide(false)
    assert.equal(page.state.restartRequired.value, true)
    assert.equal(page.state.failed.value, true)
    assert.deepEqual(sdk.operations, ['getDeviceInteractionById', 'postDeviceInteractionById'])
  } finally {
    page.close()
  }
})

test('device confirmation reloads only after the server rejects the decision', async () => {
  const sdk = scriptedSdk(
    prompt({ device: true }),
    rejection(401, 'Sign in again'),
    prompt({ authenticated: false, device: true }),
  )
  const page = consentPage('device', sdk, deviceRequest)
  try {
    await page.state.load()
    await page.state.decide(true)
    assert.equal(sdk.operations.length, 1)
    assert.ok(page.state.error.value)

    page.state.confirmed.value = true
    await page.state.decide(true)
    assert.deepEqual(sdk.operations.slice(1), [
      'postDeviceInteractionById',
      'getDeviceInteractionById',
    ])
    assert.equal(page.state.interaction.value.authenticated, false)
    assert.equal(page.state.error.value, 'Sign in again')
  } finally {
    page.close()
  }
})

test('device consent only accepts a device request and publishes its new status immediately', async () => {
  const other = consentPage('device', scriptedSdk(), request)
  try {
    await other.state.load()
    assert.deepEqual(other.navigation, [
      { location: { path: '/authorize', query: { request } }, options: { replace: true } },
    ])
  } finally {
    other.close()
  }

  const sdk = scriptedSdk(prompt({ device: true }), { status: 'approved' })
  const page = consentPage('device', sdk, deviceRequest)
  try {
    await page.state.load()
    const seen = []
    const stop = vue.watch(page.state.interaction, (value) => seen.push(value.status), {
      flush: 'sync',
    })
    try {
      page.state.confirmed.value = true
      await page.state.decide(true)
      assert.deepEqual(seen, ['approved'])
    } finally {
      stop()
    }
  } finally {
    page.close()
  }
})

test('a code from the address only prefills the field and asks the router to replace the entry', async () => {
  const sdk = scriptedSdk()
  const page = consentPage('device', sdk)
  try {
    page.route.query.user_code = ' bcdf - ghjk '
    await page.mounted[0]()
    assert.equal(page.state.code.value, 'BCDF-GHJK')
    assert.deepEqual(sdk.operations, [])
    assert.deepEqual(page.navigation[0], {
      location: { path: '/device', query: {} },
      options: { replace: true },
    })
  } finally {
    page.close()
  }
})

test('device code submission rejects invalid characters locally and sends only normalised letters', async () => {
  const submitted = []
  const sdk = {
    /** 记录实际发送到服务的代码 */
    async call(operation, { body }) {
      submitted.push({ operation, body })
      return { request_id: deviceRequest }
    },
  }
  const page = consentPage('device', sdk)
  try {
    page.state.code.value = 'AB12'
    await page.state.claim()
    assert.equal(page.state.error.value, 'device code invalid')
    assert.deepEqual(submitted, [])

    page.state.code.value = 'bcdf - gh jk'
    await page.state.claim()
    assert.deepEqual(submitted, [
      { operation: 'postDeviceClaim', body: { user_code: 'BCDF' + 'GHJK' } },
    ])
    assert.equal(page.state.error.value, '')
  } finally {
    page.close()
  }
})

test('restoring a cached consent page rechecks the decision before enabling actions', async () => {
  const destination = 'https://issuer.example.test/callback'
  const sdk = scriptedSdk(
    prompt(),
    { redirect_uri: destination },
    rejection(400, 'Interaction already used'),
  )
  const page = consentPage('authorize', sdk, request)

  try {
    await page.mounted[0]()
    page.mounted[1]()
    await page.state.decide(true)
    assert.deepEqual(page.navigation, [{ external: destination }])
    assert.equal(page.state.busy.value, true)
    await page.state.decide(false)
    assert.deepEqual(sdk.operations, ['getOidcInteractionById', 'postOidcInteractionById'])

    page.browser.dispatchEvent(new Event('pageshow'))
    assert.equal(page.state.busy.value, true)
    page.browser.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }))
    page.browser.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }))
    await new Promise(setImmediate)
    assert.deepEqual(sdk.operations, [
      'getOidcInteractionById',
      'postOidcInteractionById',
      'getOidcInteractionById',
    ])
    assert.equal(page.state.busy.value, false)
    assert.equal(page.state.failed.value, true)
    assert.equal(page.state.interaction.value, null)
  } finally {
    page.close()
  }
})

/** 加载带有可聚焦替代项的失败视图，并返回所需的焦点 */
async function requestedFocus(retryable, restartText) {
  const mounted = []
  const focused = []
  const view = mountSetup(
    'layers/ui/app/components/InteractionFailure.vue',
    {
      useLocale,
      /** 捕获已挂载的钩子以实现明确投递 */
      onMounted: (callback) => mounted.push(callback),
    },
    { error: 'Authorisation request expired', retryable, restartText },
  )

  try {
    view.state.retry.value = {
      /** 记录主要关注重试控制 */
      focus: () => focused.push('retry'),
    }
    if (restartText) {
      view.state.restart.value = {
        /** 记录重点关注替换设备码的控制 */
        focus: () => focused.push('restart'),
      }
    }

    view.state.exit.value = {
      $el: {
        /** 记录关注退出链接 */
        focus: () => focused.push('exit'),
      },
    }
    await mounted[0]()
    return focused
  } finally {
    view.close()
  }
}

test('the failure view moves focus to retry, or to the exit when retry cannot help', async () => {
  assert.deepEqual(await requestedFocus(true), ['retry'])
  assert.deepEqual(await requestedFocus(false), ['exit'])
  assert.deepEqual(await requestedFocus(false, 'Enter another code'), ['restart'])
})
