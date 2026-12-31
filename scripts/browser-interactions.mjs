// cspell:ignore authorize canceled dialog
import assert from 'node:assert/strict'
import {
  createBrowserAccounts,
  createBrowserApplications,
  createBrowserAudit,
  createBrowserConfiguration,
} from './test/browser-records.mjs'

const applicationURL = process.env.CERUNITE_BROWSER_APP || 'http://127.0.0.1:18970'
const debuggerURL = process.env.CERUNITE_BROWSER_DEBUGGER || 'http://127.0.0.1:18972'
const apiOrigin = process.env.CERUNITE_BROWSER_API || 'http://localhost:18971'
const pages = await (await fetch(`${debuggerURL}/json`)).json()
const target = pages.find((page) => page.type === 'page')
assert.ok(target, 'an isolated Chrome page must be available')
const socket = new WebSocket(target.webSocketDebuggerUrl)
await new Promise((resolve, reject) => {
  socket.addEventListener('open', resolve, { once: true })
  socket.addEventListener('error', reject, { once: true })
})
let sequence = 0
const responses = new Map()
const cancelledRequests = new Set()
const failures = []
const prompts = []
let confirmDiscard = false

/** 发送一个浏览器协议命令并解析其对应的响应 */
function send(method, params = {}) {
  const id = ++sequence
  return new Promise((resolve, reject) => {
    responses.set(id, { resolve, reject })
    socket.send(JSON.stringify({ id, method, params }))
  })
}

const { user, targetUser, userDetail, reviewRequest } = createBrowserAccounts()
const { application, delegatedApplication, platformProviders } = createBrowserApplications()
const { publicConfig, settings } = createBrowserConfiguration(applicationURL)
publicConfig.brand_logo_url = `${apiOrigin}/fixture-logo.svg`
const applicationBranding = {
  logo_url: `${apiOrigin}/fixture-logo.svg?application=light`,
  dark_logo_url: `${apiOrigin}/fixture-logo.svg?application=dark`,
}
const { auditCatalogue, auditRecords } = createBrowserAudit(targetUser)
const retainedRequests = new Set(['s'.repeat(43), 'device.' + 'd'.repeat(43)])
const loginResponse = { password_change_required: true, challenge_id: 'expired-password' }
const consentDecisions = []
let holdMutation = false
let heldMutation = null
let heldPath = ''
let heldMethod = ''
let reviewVerified = false
let creationVerified = false
let administratorProof = 'admin-fixture-csrf'
const mutations = []
const reviews = []
const createdUsers = []
const issuedCredentials = []
const issuedPasswords = []
const invitations = []
let pendingInvitations = []
let delegatedConnections = []

/** 记录小程序的注册和删除操作，并返回配置的平台信息 */
function delegationFixture(path, method, body) {
  if (path === '/admin/clients/delegated-client') return delegatedApplication
  if (path === '/admin/clients/delegated-client/mini-programs')
    return {
      items: delegatedConnections,
      providers: platformProviders,
      page: 1,
      page_size: 25,
      total: delegatedConnections.length,
    }

  if (path === '/admin/mini-programs') {
    if (method === 'POST') {
      delegatedConnections = [
        {
          ...body,
          id: 'delegated-connection',
          access_mode: 'delegated',
          status: 'pending',
          authorized_at: null,
          authority_epoch: 1,
          component_app_id: 'component',
        },
      ]
    }

    return {
      items: delegatedConnections,
      providers: platformProviders,
      page: 1,
      page_size: 25,
      total: delegatedConnections.length,
    }
  }
  if (path === '/admin/mini-programs/delegated-connection' && method === 'DELETE') {
    delegatedConnections = []
    return {}
  }
}

/** 返回所需的授权同意流程，并记录被接受的决策 */
function consentFixture(path, method, body) {
  if (path.startsWith('/oidc/interaction/') || path.startsWith('/device/interaction/')) {
    const id = decodeURIComponent(path.split('/').at(-1))
    if (method === 'POST') {
      consentDecisions.push({ id, body })
      return path.startsWith('/device/')
        ? { status: 'approved' }
        : { redirect_uri: `${apiOrigin}/callback` }
    }
    return {
      client: { client_id: id, name: id, branding: applicationBranding },
      scopes: ['openid'],
      authenticated: !id.replace(/^device\./, '').startsWith('first'),
      device: path.startsWith('/device/'),
      reauthenticate: false,
      mfa_required: retainedRequests.has(id) && !user.totp_enabled,
      user_code: id,
      status: 'pending',
    }
  }
}

/** 在测试数据中列出、发布或撤销待处理的邀请 */
function invitationFixture(path, method, body) {
  if (path === '/admin/invitations') {
    if (method === 'GET')
      return {
        items: pendingInvitations,
        page: requestedPage,
        page_size: 25,
        total: pendingInvitations.length,
      }
    invitations.push(body)

    pendingInvitations.unshift({
      ...body,
      id: 'invitation-' + invitations.length,
      issued_by: user.uid,
      created_at: '2026-11-12T00:00:00Z',
      expires_at: '2026-11-13T00:00:00Z',
    })
    return { queued: true }
  }
  if (method === 'DELETE' && path.startsWith('/admin/invitations/')) {
    const id = path.split('/').at(-1)
    pendingInvitations = pendingInvitations.filter((invitation) => invitation.id !== id)
    return { ok: true }
  }
}

/** 提供账号会话、个人资料和验证响应 */
function accountFixture(path, body) {
  if (path === '/public/config') return publicConfig
  if (path === '/auth/session') return { user, csrf_token: 'fixture-csrf' }
  if (path === '/admin-auth/session') return { user, csrf_token: administratorProof }
  if (path === '/auth/login') return loginResponse
  if (path === '/auth/code') return { challenge_id: 'code-challenge' }
  if (path === '/auth/mfa') return { user, csrf_token: 'fixture-csrf' }
  if (path === '/auth/password/complete') return { mfa_required: true, challenge_id: 'late-mfa' }
  if (path === '/account/passkeys') return { passkeys: [] }
  if (['/account/sessions', '/account/apps', '/account/identities'].includes(path))
    return { items: [], total: 0, page: 1, page_size: 25 }
  if (path === '/account/deletion-request') return { request: null }

  if (path === '/account/totp/begin')
    return {
      secret: 'JBSWY3DPEHPK3PXP',
      uri: 'otpauth://totp/Fixture?secret=JBSWY3DPEHPK3PXP&issuer=Fixture',
    }
  if (path === '/account/totp/confirm') {
    user.totp_enabled = true
    return { user, csrf_token: 'fixture-csrf', recovery_codes: ['synthetic-recovery-code'] }
  }
  if (path === '/account/profile') {
    const { expected_updated_at, ...changes } = body
    assert.equal(expected_updated_at, user.updated_at)
    Object.assign(user, changes, {
      updated_at: new Date(Date.parse(user.updated_at) + 1000).toISOString(),
    })
    return { user, login_required: false }
  }
}

/** 返回选定的应用及其直接的小程序连接 */
function applicationFixture(path) {
  if (path === '/admin/clients/test-client') return application
  if (path === '/admin/clients/test-client/mini-programs')
    return {
      items: [
        {
          id: 'connection',
          access_mode: 'direct',
          platform: 'wechat',
          app_id: 'fixture-app',
          status: 'active',
          authority_epoch: 1,
        },
      ],
      providers: platformProviders,
      page: 1,
      page_size: 25,
      total: 1,
    }
}

/** 提供版本化的设置和管理员签名密钥摘要 */
function settingsFixture(path, method, body) {
  if (path === '/admin/settings') {
    if (method === 'PATCH') {
      mutations.push({ path, body })
      assert.equal(body.expected_revision, settings.revision)
      Object.assign(settings, body, { revision: settings.revision + 1 })
      publicConfig.login_preference = settings.login_preference
      delete settings.expected_revision
    }
    return settings
  }
  if (path === '/admin/signing-keys') return { keys: [], active_kid: '' }
}

/** 返回并修改管理目录中的账号信息 */
function directoryFixture(path, method, body) {
  if (path === `/admin/users/${targetUser.uid}`) {
    if (method === 'PATCH') {
      mutations.push({ path, body })
      if (body.expected_updated_at) assert.equal(body.expected_updated_at, targetUser.updated_at)
      Object.assign(targetUser, body, {
        updated_at: new Date(Date.parse(targetUser.updated_at) + 1000).toISOString(),
      })
      delete targetUser.expected_updated_at
      if (body.custom_data) userDetail.custom_data = body.custom_data
      return targetUser
    }
    return userDetail
  }

  if (path === `/admin/users/${targetUser.uid}/lockout`) return []
  if (
    ['sessions', 'apps', 'identities'].some(
      (list) => path === `/admin/users/${targetUser.uid}/${list}`,
    )
  )
    return { items: [], total: 0, page: 1, page_size: 25 }
  if (path === `/admin/users/${targetUser.uid}/temporary-password`) {
    userDetail.temporary_password_expires_at = new Date(Date.now() + 60000).toISOString()
    return { expires_at: userDetail.temporary_password_expires_at }
  }

  if (path === '/admin/users') {
    if (method === 'POST') {
      createdUsers.push(body)
      return { user: { ...targetUser, ...body }, initial_password: 'synthetic-created-password' }
    }
    return { items: [targetUser], total: 120, page: requestedPage, page_size: 50 }
  }

  if (path === `/admin/users/${targetUser.uid}/password`) {
    issuedPasswords.push(path)
    return { initial_password: 'synthetic-reset-password' }
  }
}

/** 返回待删除的请求和已验证的审核决定记录 */
function deletionFixture(path, body) {
  if (path === '/admin/deletion-requests')
    return {
      items: reviewRequest.status === 'pending' ? [reviewRequest] : [],
      total: reviewRequest.status === 'pending' ? 1 : 0,
      page: 1,
      page_size: 50,
    }
  if (path === '/admin-auth/reauth') {
    reviewVerified = true
    creationVerified = true
    administratorProof += '-renewed'
    return { ok: true, csrf_token: administratorProof }
  }

  if (path.endsWith('/deletion-requests/deletion-request/review')) {
    reviews.push(body)
    reviewRequest.status = body.decision === 'approve' ? 'approved' : 'rejected'
    return {}
  }
}

/** 提供两页历史记录的最新数据和一份较旧的数据 */
function historyPage(query, recent, older) {
  const page = Number(query.page || '1')
  const items = page === 1 ? Array.from({ length: 25 }, recent) : [older]
  return { items, total: 26, page, page_size: 25 }
}

/** 记录分配给各个场景的个人信息和管理凭据 */
function credentialFixture(path, method, body, query) {
  if (path === '/account/personal-tokens' || path === '/admin/management-credentials') {
    if (method === 'POST') {
      issuedCredentials.push({ path, body })
      if (path === '/account/personal-tokens')
        return { credential: { id: 'fixture-token' }, token: 'synthetic-personal-token' }
      return {
        credential: { client_id: 'fixture-worker' },
        client_secret: 'synthetic-management-secret',
      }
    }

    if (path === '/admin/management-credentials') {
      const older = {
        client_id: 'retired-worker',
        name: 'Previous management credential',
        created_at: '2026-01-01T00:00:00Z',
        expires_at: '2099-01-01T00:00:00Z',
        revoked_at: '2026-01-02T00:00:00Z',
      }
      return historyPage(
        query,
        (_, index) => ({
          ...older,
          client_id: `worker-${index}`,
          name: `Current worker ${index}`,
          revoked_at: null,
        }),
        older,
      )
    }

    return { items: [], total: 0, page: 1, page_size: 25 }
  }
}

/** 提供静态应用目录的页面，包括后续页面上的应用 */
function applicationPage(query) {
  const support = Array.from({ length: 26 }, (_, index) => ({
    ...application,
    client_id: `support-app-${index + 1}`,
    name: `Support application ${index + 1}`,
    allow_impersonation: true,
  }))
  const q = (query.q || '').toLowerCase()
  const matches = [application, delegatedApplication, ...support].filter(
    (item) =>
      (!query.application_type || query.application_type === item.application_type) &&
      (!query.allow_impersonation ||
        String(!!item.allow_impersonation) === query.allow_impersonation) &&
      [item.name, item.client_id].some((value) => value.toLowerCase().includes(q)),
  )

  const size = Number(query.page_size) || 25
  const offset = (requestedPage - 1) * size
  return {
    items: matches.slice(offset, offset + size),
    total: matches.length,
    page: requestedPage,
    page_size: size,
  }
}

/** 返回剩余的只读连接器、应用和审计目录 */
function catalogueFixture(path, query) {
  if (path === '/admin/connectors')
    return { items: [], drivers: [], capability_counts: {}, total: 0, page: 1, page_size: 25 }
  if (path === '/admin/clients') return applicationPage(query)
  if (path === '/admin/dynamic-clients')
    return { items: [], total: 0, page: requestedPage, page_size: 25 }

  if (path === `/admin/users/${targetUser.uid}/impersonations`) {
    const older = {
      id: 'prior-ticket',
      actor: 'operator',
      client_id: 'support-app-1',
      reason: 'Earlier support access',
      scopes: ['openid'],
      created_at: '2026-01-01T00:00:00Z',
      expires_at: '2099-01-01T00:00:00Z',
    }
    return historyPage(
      query,
      (_, index) => ({ ...older, id: `ticket-${index}`, reason: 'Current support access' }),
      older,
    )
  }

  if (path === '/admin/audit/events') return { groups: auditCatalogue }
  if (path === '/admin/audit')
    return { items: auditRecords, total: auditRecords.length, page: requestedPage, page_size: 50 }
  return {}
}

/** 响应由测试数据所拥有的场景中的浏览器请求 */
function fixture(path, method, body, query) {
  return (
    accountFixture(path, body) ??
    applicationFixture(path) ??
    delegationFixture(path, method, body) ??
    consentFixture(path, method, body) ??
    invitationFixture(path, method, body) ??
    settingsFixture(path, method, body) ??
    directoryFixture(path, method, body) ??
    deletionFixture(path, body) ??
    credentialFixture(path, method, body, query) ??
    catalogueFixture(path, query)
  )
}

const answered = []
const listQueries = []
let requestedPage = 1
let unavailablePath = ''

/** 核验受保护写请求附带的凭据，并返回是否须继续验证 */
function administratorVerification(path, method, headers) {
  if (method !== 'POST') return false
  const review = path.endsWith('/deletion-requests/deletion-request/review')
  if (!review && path !== '/admin/users') return false
  if (!(review ? reviewVerified : creationVerified)) return true

  const requestProof = Object.entries(headers).find(
    ([name]) => name.toLowerCase() === 'x-csrf-token',
  )
  assert.equal(requestProof?.[1], administratorProof)
  return false
}

/** 在不访问任何已部署的账号或凭据的情况下满足 API 请求 */
async function fulfil(request) {
  // 返回固定宽高的图像，让布局测试能测量实际渲染宽度
  if (new URL(request.request.url).pathname === '/fixture-logo.svg') {
    return send('Fetch.fulfillRequest', {
      requestId: request.requestId,
      responseCode: 200,
      responseHeaders: [{ name: 'Content-Type', value: 'image/svg+xml' }],
      body: Buffer.from(
        '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="48"><rect width="240" height="48" fill="teal"/></svg>',
      ).toString('base64'),
    })
  }

  const path = new URL(request.request.url).pathname.replace(/^\/api\/v1/, '')
  const method = request.request.method
  if (
    (holdMutation && method === 'PATCH') ||
    (path === heldPath && (!heldMethod || method === heldMethod))
  ) {
    heldMutation = request
    return
  }
  const body = request.request.postData ? JSON.parse(request.request.postData) : {}
  answered.push(`${method} ${path}`)
  const query = Object.fromEntries(new URL(request.request.url).searchParams)
  if (method === 'GET' && ['/admin/users', '/admin/audit', '/admin/clients'].includes(path))
    listQueries.push({ path, query })
  requestedPage = Number(query.page) || 1

  // 在验证之前拒绝受保护的写入操作，并模拟请求的读取失败
  const protectedMutation = administratorVerification(path, method, request.request.headers)
  const unavailable = method === 'GET' && path === unavailablePath
  const status = protectedMutation ? 403 : unavailable ? 503 : 200
  const refusal = protectedMutation
    ? { code: 403, error_key: 'reauthentication_required', msg: 'Renew authentication' }
    : { code: 503, error_key: 'service_unavailable', msg: '服务暂时不可用' }
  const envelope =
    status === 200
      ? { code: 200, data: method === 'OPTIONS' ? {} : fixture(path, method, body, query) }
      : { ...refusal, data: null }

  await send('Fetch.fulfillRequest', {
    requestId: request.requestId,
    responseCode: status,
    responseHeaders: [
      { name: 'Content-Type', value: 'application/json' },
      { name: 'Access-Control-Allow-Origin', value: applicationURL },
      { name: 'Access-Control-Allow-Credentials', value: 'true' },
      { name: 'Access-Control-Allow-Methods', value: 'GET, POST, PATCH, DELETE, OPTIONS' },
      {
        name: 'Access-Control-Allow-Headers',
        value: 'Content-Type, X-CSRF-Token, X-Cerunite-Client, Accept-Language',
      },
    ],
    body: Buffer.from(JSON.stringify(envelope)).toString('base64'),
  })
}

socket.addEventListener('message', (event) => {
  const message = JSON.parse(event.data)
  if (message.id) {
    const response = responses.get(message.id)
    responses.delete(message.id)
    if (message.error) response?.reject(message.error)
    else response?.resolve(message.result)
  } else if (message.method === 'Fetch.requestPaused') {
    void fulfil(message.params).catch((failure) => failures.push(failure))
  } else if (message.method === 'Network.loadingFailed' && message.params.canceled) {
    cancelledRequests.add(message.params.requestId)
  } else if (message.method === 'Page.javascriptDialogOpening') {
    prompts.push(message.params.message)
    void send('Page.handleJavaScriptDialog', { accept: confirmDiscard })
  } else if (message.method === 'Runtime.exceptionThrown') {
    failures.push(message.params.exceptionDetails.text)
  } else if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'warning') {
    const values = message.params.args.map((argument) => String(argument.value || ''))
    if (values.some((value) => value.includes('NUXT_E2005')))
      failures.push('middleware used an implicit route')
  }
})

/** 评估浏览器表达式并报告其可序列化结果 */
async function evaluate(expression) {
  const result = await send('Runtime.evaluate', {
    expression,
    returnByValue: true,
    awaitPromise: true,
  })
  assert.equal(result.exceptionDetails, undefined, JSON.stringify(result.exceptionDetails))
  return result.result.value
}

const confirmation =
  'document.querySelector(\'dialog[aria-labelledby="confirmation-title"][open]\')'
let answering = false

/** 回应开放的确认对话，使用预设的决策并记录其消息 */
async function answerConfirmation() {
  if (answering) return
  answering = true
  try {
    const message = await evaluate(
      `${confirmation}?.querySelector('#confirmation-message')?.textContent || ''`,
    )
    if (!message) return
    prompts.push(message)

    // 在确认前输入必填的短语，或通过取消控制进行拒绝
    if (confirmDiscard) {
      await evaluate(`(() => {
        const field = ${confirmation}.querySelector('input')
        if (!field) return
        field.value = field.placeholder
        field.dispatchEvent(new Event('input', { bubbles: true }))
      })()`)
      await evaluate(`${confirmation}.querySelector('button:not([type=button])').click()`)
    } else await evaluate(`${confirmation}.querySelector('button[type=button]').click()`)
    await until(`!${confirmation}`)
  } catch (failure) {
    failures.push(failure)
  } finally {
    answering = false
  }
}
const confirmations = setInterval(answerConfirmation, 100)

/** 在浏览器测试截止时间内等待渲染条件满足 */
async function until(expression) {
  const deadline = Date.now() + 45000
  while (Date.now() < deadline) {
    if (typeof expression === 'function' ? await expression() : await evaluate(expression)) return
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  assert.fail(`browser condition timed out: ${expression}\n${await pageSummary()}`)
}

const pageDescription = `JSON.stringify({
  address: location.pathname + location.search,
  dialogues: Array.from(document.querySelectorAll('dialog[open]'))
    .map(dialogue => dialogue.getAttribute('aria-labelledby')),
  messages: Array.from(document.querySelectorAll('[role=alert], [role=status]'))
    .map(element => element.textContent.trim().slice(0, 160)),
})`

/** 描述了页面地址、开启的对话、报告的消息以及失败的等待过程中最新的请求 */
async function pageSummary() {
  const requests = `latest requests: ${answered.slice(-8).join(', ')}`
  const page = await evaluate(pageDescription).catch(
    (failure) => `page summary unavailable: ${failure.message}`,
  )
  return `${page}\n${requests}`
}

/** 通过浏览器的输入管道触发键盘事件 */
async function key(value, modifiers = 0) {
  await send('Input.dispatchKeyEvent', {
    type: 'keyDown',
    key: value,
    code: value,
    modifiers,
    windowsVirtualKeyCode: value === 'Tab' ? 9 : 27,
  })
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: value, code: value, modifiers })
}

/** 等待可见的按钮或链接，并根据其显示的文本进行点击 */
async function click(text, selector = 'button') {
  await until(`
    (() => {
      const element = Array.from(document.querySelectorAll(${JSON.stringify(selector)}))
        .find(node => node.textContent.trim() === ${JSON.stringify(text)} && node.getClientRects().length)
      if (!element) return false
      element.click()
      return true
    })()
  `)
}

/** 验证移动端和桌面端导航状态下的实际键盘焦点 */
async function navigation() {
  const panel = "document.querySelector('#account-navigation')"
  const trigger = "document.querySelector('[aria-controls=account-navigation]')"
  await until(`${panel} && ${panel}.inert`)
  await evaluate(`${panel}.querySelector('a').focus()`)
  assert.equal(await evaluate(`${panel}.contains(document.activeElement)`), false)
  await evaluate(`${trigger}.click()`)
  await until(
    `${trigger}.getAttribute('aria-expanded') === 'true' && ${panel}.contains(document.activeElement)`,
  )
  await evaluate(`Array.from(${panel}.querySelectorAll('a')).at(-1).focus()`)
  await key('Tab')
  assert.equal(await evaluate(`document.activeElement === ${panel}.querySelector('a')`), true)
  await key('Tab', 8)

  assert.equal(
    await evaluate(`document.activeElement === Array.from(${panel}.querySelectorAll('a')).at(-1)`),
    true,
  )
  await key('Escape')
  await until(`${panel}.inert && document.activeElement === ${trigger}`)
  assert.equal(await evaluate(`${trigger}.getAttribute('aria-expanded')`), 'false')

  // 展开桌面侧栏时应展示完整的横向品牌标志
  await send('Emulation.setDeviceMetricsOverride', {
    width: 1280,
    height: 900,
    deviceScaleFactor: 1,
    mobile: false,
  })
  await until(`!${panel}.inert`)
  await checkBrandLogo()
  await evaluate(`${panel}.querySelector('a').focus()`)
  assert.equal(await evaluate(`${panel}.contains(document.activeElement)`), true)
  await send('Emulation.setDeviceMetricsOverride', {
    width: 390,
    height: 844,
    deviceScaleFactor: 1,
    mobile: false,
  })
  await until(`${panel}.inert && document.activeElement === ${trigger}`)
}

/** 验证凭据草稿在类别变更后仍然有效，并且需要授权同意才能丢弃 */
async function miniProgramDraft() {
  const secret = "document.querySelector('input[autocomplete=new-password]')"
  await until(`${secret}`)
  await evaluate(
    `${secret}.value = 'synthetic-browser-secret'; ${secret}.dispatchEvent(new Event('input', { bubbles: true }))`,
  )
  await click('常规设置')
  await evaluate(`
    window.typeControl = Array.from(document.querySelectorAll('label select'))
      .find(element => element.closest('label').textContent.includes('应用类型'))
    window.typeControl.value = 'alipay_mini'
    window.typeControl.dispatchEvent(new Event('change', { bubbles: true }))
  `)
  await click('小程序登录')
  assert.equal(await evaluate(`${secret}.value`), 'synthetic-browser-secret')

  // 在部分隐藏且航班已取消的情况下，保持草稿可用
  await click('常规设置')
  await evaluate(
    `window.typeControl.value = 'wechat_mini'; window.typeControl.dispatchEvent(new Event('change', { bubbles: true }))`,
  )
  await click('品牌化')
  assert.equal(await evaluate(`${secret}.value`), 'synthetic-browser-secret')
  assert.equal(await evaluate(`${secret}.getClientRects().length`), 0)
  await click('小程序登录')
  assert.equal(await evaluate(`${secret}.value`), 'synthetic-browser-secret')
  await click('品牌化')
  await click('← 返回应用管理', 'a')
  await until(() => prompts.length === 1)

  assert.equal(await evaluate('window.location.pathname'), '/admin/clients/test-client')
  assert.equal(prompts.length, 1)
  await click('小程序登录')
  assert.equal(await evaluate(`${secret}.value`), 'synthetic-browser-secret')
  await click('更新凭据')
  await until(`${secret}.value === ''`)
  assert.equal(prompts.length, 1)
  confirmDiscard = true
  await evaluate(
    `${secret}.value = 'second-synthetic-secret'; ${secret}.dispatchEvent(new Event('input', { bubbles: true }))`,
  )
  await click('← 返回应用管理', 'a')
  await until('window.location.pathname === "/admin/clients"')
  assert.equal(prompts.length, 2)
}

/** 返回一个浏览器表达式，该表达式根据可见标签选择输入项 */
function labelledInput(label, root = 'document') {
  return `Array.from(${root}.querySelectorAll('label'))
    .find(element => element.textContent.includes(${JSON.stringify(label)}))
    ?.querySelector('input, textarea')`
}

/** 通过原生输入事件更改渲染表单字段 */
async function input(expression, value) {
  await evaluate(
    `window.field = ${expression}; window.field.value = ${JSON.stringify(value)}; window.field.dispatchEvent(new Event('input', { bubbles: true }))`,
  )
}

/** 通过原生指针事件和焦点处理来点击渲染的控制元素 */
async function pointerClick(expression) {
  const point = await evaluate(`(() => {
    const element = ${expression}; element.scrollIntoView({ block: 'center' });
    const box = element.getBoundingClientRect();
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  })()`)
  await send('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    button: 'left',
    clickCount: 1,
    ...point,
  })
  await send('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    button: 'left',
    clickCount: 1,
    ...point,
  })
}

/** 验证每个选择器都能恢复键盘焦点，并且符合外部指针目标的要求 */
async function selectorFocus() {
  await send('Page.navigate', { url: `${applicationURL}/login?ui_locales=zh-CN` })
  const identifier = 'document.querySelector(\'input[aria-label="用户名、邮箱或手机号"]\')'
  await until(identifier)
  const identifierLabel = `${identifier}.labels[0]`
  assert.equal(await evaluate(`${identifierLabel}?.textContent.trim()`), '用户名、邮箱或手机号')
  await pointerClick(identifierLabel)
  assert.equal(await evaluate(`document.activeElement === ${identifier}`), true)

  // 检查标头的选择、转义以及外部指针的取消操作
  for (const label of ['语言', '外观']) {
    const trigger = `document.querySelector('button[aria-label=${JSON.stringify(label)}]')`
    await evaluate(`${trigger}.click()`)
    await until(
      `${trigger}.getAttribute('aria-expanded') === 'true' && document.activeElement.hasAttribute('data-selector-option')`,
    )
    assert.equal(
      await evaluate(
        `document.activeElement.matches('[aria-current="true"], [aria-pressed="true"]')`,
      ),
      true,
      'opening the selector should focus its selected option',
    )
    await evaluate('document.activeElement.click()')
    await until(
      `document.activeElement === ${trigger} && ${trigger}.getAttribute('aria-expanded') === 'false'`,
    )

    await evaluate(`${trigger}.click()`)
    await until(`${trigger}.getAttribute('aria-expanded') === 'true'`)
    await key('Escape')
    await until(
      `document.activeElement === ${trigger} && ${trigger}.getAttribute('aria-expanded') === 'false'`,
    )
    await evaluate(`${trigger}.click()`)
    await until(`${trigger}.getAttribute('aria-expanded') === 'true'`)
    await pointerClick(identifier)
    await until(
      `document.activeElement === ${identifier} && ${trigger}.getAttribute('aria-expanded') === 'false'`,
    )

    // 取消选择最后一个选项后，菜单应关闭，焦点将转移到下一个控件上
    await evaluate(`${trigger}.click()`)
    const options = `document.getElementById(${trigger}.getAttribute('aria-controls'))`
    await until(`${options}?.contains(document.activeElement)`)
    await evaluate(
      `Array.from(${options}.querySelectorAll('[data-selector-option]')).at(-1).focus()`,
    )
    await key('Tab')
    await until(
      `!${trigger}.parentElement.contains(document.activeElement) && ${trigger}.getAttribute('aria-expanded') === 'false'`,
    )
  }

  await countrySelectorFocus(identifier)
}

/** 验证区域选择器是否将其搜索字段聚焦，并恢复相应的控制 */
async function countrySelectorFocus(identifier) {
  const outside = "document.querySelector('button[aria-label=语言]')"
  await pointerClick(identifier)
  await send('Input.insertText', { text: '13800138000' })
  await key('Tab')
  const trigger = 'document.querySelector(\'button[aria-label="国家或地区区号"]\')'
  await until(`!${trigger}.closest('[inert]')`)
  await evaluate(`${trigger}.click()`)
  await until("document.activeElement === document.querySelector('input[type=search]')")
  await evaluate(
    `document.getElementById(${trigger}.getAttribute('aria-controls')).querySelector('button[aria-current=true]').click()`,
  )
  await until(`document.activeElement === ${trigger}`)

  await evaluate(`${trigger}.click()`)
  await until("document.activeElement === document.querySelector('input[type=search]')")
  await key('Escape')
  await until(`document.activeElement === ${trigger}`)
  await evaluate(`${trigger}.click()`)
  await until(`${trigger}.getAttribute('aria-expanded') === 'true'`)
  await pointerClick(outside)
  await until(
    `${trigger}.getAttribute('aria-expanded') === 'false'
    && document.getElementById(${outside}.getAttribute('aria-controls'))?.contains(document.activeElement)`,
  )
  await key('Escape')
  await until(`document.activeElement === ${outside}`)
}

/** 选择国家或地区列表的最后一项，验证滚动到底后未被卡片裁剪 */
async function selectLastRegion(width) {
  await send('Emulation.setDeviceMetricsOverride', {
    width,
    height: 844,
    deviceScaleFactor: 1,
    mobile: false,
  })
  const button = 'document.querySelector("#contacts .calling-code-slot button")'
  const last = 'Array.from(document.querySelectorAll("#contacts [data-selector-option]")).at(-1)'
  // 区号按钮随手机号输入展开，等待布局和按钮都可点击
  await until(`(() => {
    const target = ${button}
    if (!target || target.closest('[inert]') || target.parentElement.clientWidth < target.offsetWidth) return false
    target.scrollIntoView({block:'center'})
    const box=target.getBoundingClientRect()
    return target.contains(document.elementFromPoint(box.left+box.width/2,box.top+box.height/2))
  })()`)
  await pointerClick(button)
  await until(`${last} && !${last}.closest('[inert]')`)
  const dial = await evaluate(`${last}.lastElementChild.textContent.trim()`)

  // 只滚动菜单内部和窗口，保持卡片自身的位置不变
  await evaluate(`(() => {
    const option = ${last}
    option.parentElement.scrollTop = option.parentElement.scrollHeight
    window.scrollBy(0,option.getBoundingClientRect().top - 440)
  })()`)
  await until(`(() => {
    const item=${last}
    const rect=item.getBoundingClientRect()
    return item.contains(document.elementFromPoint(rect.left+rect.width/2, rect.top+rect.height/2))
  })()`)
  await pointerClick(last)
  await until(
    `${button}.getAttribute('aria-expanded') === 'false' && ${button}.textContent.includes(${JSON.stringify(dial)})`,
  )
  await until(`!${last}`)
}

/** 在个人资料及登录安全页核对电话区号菜单 */
async function contactRegionMenus() {
  const original = publicConfig.message_delivery
  const enabled = publicConfig.sms_enabled
  try {
    publicConfig.message_delivery = { email: { contact: true }, sms: { contact: true } }
    publicConfig.sms_enabled = true
    for (const page of ['profile', 'security']) {
      await send('Page.navigate', { url: `${applicationURL}/${page}` })
      const trigger = 'Array.from(document.querySelectorAll("#contacts dl button")).at(-1)'
      await until(trigger)
      await pointerClick(trigger)
      const field = 'document.querySelector("#contacts input[name=identifier]")'
      await until(field)
      await input(field, '+8613800138000')
      for (const width of [320, 1440, 390]) await selectLastRegion(width)
    }
  } finally {
    publicConfig.message_delivery = original
    publicConfig.sms_enabled = enabled
  }
}

/** 按可见标签定位登录方式，指针操作同时验证遮挡和命中范围 */
function loginTab(index) {
  return `document.querySelectorAll('[role=tablist] [role=tab]')[${index}]`
}

/** 在窄屏和桌面布局中实际替换第三位，确保光标与格子吻合 */
async function replaceDigit(field, boxes) {
  for (const width of [1440, 390]) {
    await send('Emulation.setDeviceMetricsOverride', {
      width,
      height: 844,
      deviceScaleFactor: 1,
      mobile: false,
    })
    await input(field, '123456')
    await until(`${field}.value === '123456'`)
    await pointerClick(`document.querySelectorAll('${boxes}')[2]`)
    await send('Input.insertText', { text: '9' })
    assert.equal(await evaluate(`${field}.value`), '129456')
  }
}

/** 从后台保存首选方式，再用新打开的登录页检查默认表单和切换按钮 */
async function preferredSignInJourney() {
  await send('Page.navigate', { url: `${applicationURL}/admin/settings?ui_locales=zh-CN` })
  const field = 'document.querySelector("select[data-validation-field=login_preference]")'
  await until(`${field}?.value === 'password'`)
  await evaluate(
    `${field}.value = 'code'; ${field}.dispatchEvent(new Event('change', {bubbles:true}))`,
  )
  await click('保存设置')
  await until(() => settings.login_preference === 'code')

  await send('Page.navigate', { url: `${applicationURL}/login?ui_locales=zh-CN` })
  const password = "document.querySelector('input[autocomplete=current-password]')"
  await until(`${loginTab(1)}?.getAttribute('aria-selected') === 'true'`)
  assert.equal(await evaluate(`!!${password}`), false)
  await pointerClick(loginTab(0))
  await until(password)
  await pointerClick(loginTab(1))
  await until(`!${password}`)
}

/** 检查横向品牌标志的实际宽度、链接名称以及是否出现重复文字 */
async function checkBrandLogo(split = false) {
  const selector = `document.querySelector('a[aria-label] img[src$="fixture-logo.svg"]')`
  await until(`${selector}?.naturalWidth > 0`)
  const [width, height, text, name, total] = await evaluate(
    `(() => {
      const img=${selector}
      const link=img.closest('a')
      const bounds=img.getBoundingClientRect()
      return [
        bounds.width,
        bounds.height,
        link.textContent.trim(),
        link.getAttribute('aria-label'),
        document.querySelectorAll('a[href="/"] img[src$="fixture-logo.svg"]').length,
      ]
    })()`,
  )

  assert.ok(width > 100)
  assert.ok(height > 0)
  if (split) assert.equal(total, 1)
  assert.equal(text, '')
  assert.ok(name)
}

/** 验证显式重启操作会清除密码，同时保留登录地址 */
async function authenticationRestart() {
  const request = 'r'.repeat(43)
  await send('Page.navigate', {
    url: `${applicationURL}/login?request=${request}&next=/security&ui_locales=fr-CA%20zh-CN`,
  })
  const identifier = 'document.querySelector(\'input[aria-label="用户名、邮箱或手机号"]\')'
  const password = "document.querySelector('input[autocomplete=current-password]')"
  await until(identifier)

  // 在桌面和手机宽度下比较图片与登录表单的实际中心
  for (const width of [1280, 390]) {
    await send('Emulation.setDeviceMetricsOverride', {
      width,
      height: 844,
      deviceScaleFactor: 1,
      mobile: false,
    })
    await until(`window.innerWidth === ${width}`)
    await checkBrandLogo(true)
  }

  await input(identifier, 'fixture@example.test')
  await input(password, 'synthetic-login-password')
  await click('登录')
  await until("document.querySelector('input[autocomplete=new-password]')")
  const originalLocation = await evaluate('window.location.href')
  await click('重新开始登录')
  await until(password)
  assert.equal(await evaluate(`${password}.value`), '')
  assert.equal(await evaluate('window.location.href'), originalLocation)

  await submitPasswordReplacement(password)
  await submitSecondFactor()
  await until("window.location.pathname === '/authorize'")
  assert.equal(await evaluate("new URL(location.href).searchParams.get('request')"), request)
  assert.equal(
    await evaluate("new URL(location.href).searchParams.get('ui_locales')"),
    'fr-CA zh-CN',
  )
}

/** 在签发方完成提交的身份验证步骤时，检查是否禁用了重启功能 */
async function completeHeldStep(label) {
  await click(label)
  await until(() => heldMutation !== null)
  const restart =
    "Array.from(document.querySelectorAll('button')).find(node => node.textContent.trim() === '重新开始登录')"
  assert.equal(await evaluate(`${restart}.disabled`), true)
  await evaluate(`${restart}.click()`)
  assert.equal(await evaluate(`${restart}.disabled`), true)

  const mutation = heldMutation
  heldMutation = null
  heldPath = ''
  await fulfil(mutation)
}

/** 完成密码替换并开启返回的二次验证质询 */
async function submitPasswordReplacement(password) {
  await input(password, 'synthetic-login-password')
  await click('登录')
  await until("document.querySelector('input[autocomplete=new-password]')")
  const fields = "document.querySelectorAll('input[autocomplete=new-password]')"
  await input(`${fields}[0]`, 'synthetic-new-password')
  await input(`${fields}[1]`, 'synthetic-new-password')
  heldPath = '/auth/password/complete'
  heldMethod = 'POST'
  await completeHeldStep('设置密码并继续')
}

/** 完成由密码替换返回的第二个验证因素 */
async function submitSecondFactor() {
  const factor = "document.querySelector('input[autocomplete=one-time-code]')"
  await until(factor)
  await replaceDigit(factor, '.u406-mfa-box')
  await input(factor, '123456')
  heldPath = '/auth/mfa'
  heldMethod = 'POST'
  await completeHeldStep('验证并继续')
}

/** 构建显示给定文本警报的条件 */
function alertShown(text) {
  return `Array.from(document.querySelectorAll('[role=alert]')).some(node => node.textContent.includes(${JSON.stringify(text)}))`
}

/** 验证登录名、检查缺失的地址或代码请求，将焦点移至此处，并仅标记已使用的控件为有效 */
async function signInGuidance() {
  await send('Page.navigate', { url: `${applicationURL}/login?ui_locales=zh-CN` })
  const account = 'document.querySelector(\'input[aria-label="用户名、邮箱或手机号"]\')'
  await until(account)
  await pointerClick(loginTab(1))
  const contact = 'document.querySelector(\'input[aria-label="电子邮箱"]\')'
  const code = "document.querySelector('input[autocomplete=one-time-code]')"
  const request =
    "Array.from(document.querySelectorAll('button')).find(button => button.textContent.trim() === '获取验证码')"
  await until(`${contact} && ${code}`)
  await input(contact, 'fixture-user')
  await click('发送邮件登录链接')
  await until(`document.activeElement === ${contact} && ${alertShown('请先填写邮箱地址。')}`)

  // 提交一个从未被请求过的代码
  await input(contact, '+447123456789')
  await until(`${request}.disabled`)
  await input(contact, 'fixture@example.test')
  await input(code, '123456')
  assert.equal(await evaluate(`${code}.required`), false)
  await click('登录')
  await until(`document.activeElement === ${request} && ${alertShown('请先获取验证码。')}`)

  // 持有代码请求，并将请求控制与提交控制进行比较
  const submit = `${code}.closest('form').querySelector('button:not([type=button])')`
  heldPath = '/auth/code'
  heldMethod = 'POST'
  await click('获取验证码')
  await until(() => heldMutation !== null)
  await until(`${request}.querySelector('.loading')`)
  assert.equal(await evaluate(`${submit}.disabled && !${submit}.querySelector('.loading')`), true)
  const delivery = heldMutation
  heldMutation = null
  heldPath = ''
  await fulfil(delivery)

  // 提供的代码已经公开，是必需的，并且已经准备好被输入
  await until(`document.activeElement === ${code} && ${code}.required`)
  await until(
    "Array.from(document.querySelectorAll('[role=status]')).some(node => node.textContent.includes('收到邮件后，请输入 6 位验证码。'))",
  )
  assert.equal(await evaluate(`${submit}.disabled`), false)
  assert.equal(await evaluate(alertShown('请先获取验证码。')), false)

  // 缺位和非数字输入都不允许提交
  for (const value of ['12', 'abc123']) {
    await input(code, value)
    assert.equal(await evaluate(`${code}.checkValidity()`), false)
  }
  await replaceDigit(code, '.u406-b')
}

/** 验证安全注册是否保留 OIDC 和设备请求，但不进行批准 */
async function pendingAuthorisationReturn() {
  const before = consentDecisions.length
  for (const request of retainedRequests) {
    user.totp_enabled = false
    const page = request.startsWith('device.') ? 'device' : 'authorize'
    await send('Page.navigate', { url: `${applicationURL}/${page}?request=${request}` })
    await until('document.querySelector(\'a[href^="/security?request="]\')')
    await evaluate('document.querySelector(\'a[href^="/security?request="]\').click()')
    await until('window.location.pathname === "/security"')
    assert.equal(await evaluate("new URLSearchParams(location.search).get('request')"), request)

    await click('设置二步验证')
    await until('document.querySelector(\'input[pattern="[0-9]{6}"]\')')
    await input('document.querySelector(\'input[pattern="[0-9]{6}"]\')', '123456')
    await click('确认开启')
    await until(() => user.totp_enabled)
    await until(
      "Array.from(document.querySelectorAll('button')).some(button => button.textContent.trim() === '继续应用授权' && !button.disabled)",
    )
    await click('继续应用授权')
    await until(`window.location.pathname === '/${page}'`)
    assert.equal(await evaluate("new URLSearchParams(location.search).get('request')"), request)
  }
  assert.equal(consentDecisions.length, before)
}

/** 验证个人资料草稿，在保存或明确删除之前阻止其离开 */
async function personalProfileDeparture() {
  await send('Page.navigate', { url: `${applicationURL}/profile` })
  const name = labelledInput('昵称')
  await until(name)
  await input(name, 'Personal browser draft')
  confirmDiscard = false
  const before = prompts.length
  await evaluate(`document.querySelector('a[href="/devices"]').click()`)
  await until(() => prompts.length > before)
  assert.equal(await evaluate('window.location.pathname'), '/profile')
  assert.equal(await evaluate(`(${name}).value`), 'Personal browser draft')
  await click('保存资料')
  await until(() => user.display_name === 'Personal browser draft')
  await until(
    "Array.from(document.querySelectorAll('[role=status]')).some(node => node.textContent.includes('资料已更新。'))",
  )
  const after = prompts.length
  await evaluate(`document.querySelector('a[href="/devices"]').click()`)
  await until('window.location.pathname === "/devices"')
  assert.equal(prompts.length, after)
}

/** 验证后续编辑在缓慢保存后仍然有效，并且下一次提交会使用保存的版本 */
async function administrativeDrafts() {
  for (const page of [
    {
      path: '/admin/settings',
      label: '品牌名称',
      save: '保存设置',
      /** 读取存储的品牌名称 */
      read: () => settings.brand_name,
    },
    {
      path: '/admin/messaging?tab=email',
      label: '邮件主题',
      save: '保存设置',

      /** 读取存储的中国语消息主题 */
      read: () => settings.code_mail_templates['zh-CN'].subject,
    },
    {
      path: `/admin/users/${targetUser.uid}`,
      label: '昵称',
      save: '保存资料',
      disableCleanSave: true,
      /** 读取所选账号的保存显示名称 */
      read: () => targetUser.display_name,
    },
  ]) {
    await send('Page.navigate', { url: `${applicationURL}${page.path}` })
    const field = labelledInput(page.label)
    const saveButton = `Array.from(document.querySelectorAll('button')).find(button => button.textContent.trim() === ${JSON.stringify(page.save)})`
    await until(field)
    if (page.disableCleanSave) assert.equal(await evaluate(`${saveButton}?.disabled`), true)
    await input(field, 'Submitted fixture')
    holdMutation = true

    await click(page.save)
    await until(() => heldMutation !== null)
    await input(field, 'Later fixture')
    const request = heldMutation
    heldMutation = null
    holdMutation = false
    await fulfil(request)
    await until(`${saveButton}?.disabled === false`)
    assert.equal(await evaluate(`(${field}).value`), 'Later fixture')
    assert.equal(page.read(), 'Submitted fixture')
    await click(page.save)
    await until(() => page.read() === 'Later fixture')
    if (page.disableCleanSave)
      await until(
        `[...document.querySelectorAll('[role="status"]')].some(node => node.textContent.includes('用户资料已保存'))`,
      )
    await until(`${saveButton}?.disabled === ${Boolean(page.disableCleanSave)}`)
  }
  assert.equal(mutations.length, 6)
}

/** 验证嵌套审查和身份验证提示是否保留了已确认的原因 */
async function deletionRecovery() {
  await send('Page.navigate', { url: `${applicationURL}/admin/deletion-requests` })
  await until(
    "Array.from(document.querySelectorAll('button')).some(button => button.textContent.trim() === '驳回')",
  )
  await click('驳回')
  const reviewDialog =
    "document.querySelector('dialog[open][aria-labelledby=deletion-review-title]')"
  const reason = labelledInput('驳回原因', `(${reviewDialog})`)
  await until(reviewDialog)
  await until(reason)
  await input(reason, 'Retained browser review reason')
  await click('确认驳回')
  const authDialog = "document.querySelector('dialog[aria-labelledby=reauthentication-title]')"
  await until(`${authDialog}.open`)

  assert.equal(await evaluate('document.querySelectorAll("dialog[open]").length'), 2)
  assert.equal(await evaluate(`(${reason}).value`), 'Retained browser review reason')
  assert.equal(reviews.length, 0)
  await input(labelledInput('当前密码', authDialog), 'synthetic-verification-password')
  await click('确认身份', 'dialog[aria-labelledby=reauthentication-title] button')
  await until(
    `Array.from(${authDialog}.querySelectorAll('button')).some(button => button.textContent.trim() === '继续原操作')`,
  )
  assert.equal(reviews.length, 0)
  await click('继续原操作')
  await until(() => reviews.length === 1)
  await until('document.querySelectorAll("dialog[open]").length === 0')
  assert.equal(reviews[0].reason, 'Retained browser review reason')
  assert.equal(reviews[0].decision, 'reject')
}

/** 检查双层模态框中操作按钮在桌面和窄屏上的实际位置 */
async function checkVerificationLayout(dialogue) {
  const measure = `Array.from(${dialogue}.querySelectorAll('.modal-box .btn'))
    .map(node=>node.getBoundingClientRect().toJSON()).filter(box=>box.width)`

  // 桌面并排比较按钮顶部，窄屏检查按钮逐项换行且没有溢出
  for (const width of [1000, 320]) {
    await send('Emulation.setDeviceMetricsOverride', {
      width,
      height: 844,
      deviceScaleFactor: 1,
      mobile: false,
    })
    await until(`innerWidth===${width}`)
    const boxes = await evaluate(measure)
    assert.ok(boxes.length >= 2)
    for (const box of boxes) assert.ok(box.left >= 0 && box.right <= width + 1)
    if (width === 1000) assert.ok(boxes.every((box) => Math.abs(box.y - boxes[0].y) < 2))
    else assert.ok(boxes.every((box, index) => !index || box.y >= boxes[index - 1].bottom - 1))
  }

  await send('Emulation.setDeviceMetricsOverride', {
    width: 390,
    height: 844,
    deviceScaleFactor: 1,
    mobile: false,
  })
}
/** 验证启用的临时密码在收到确认或离开之前仍具有可复制性 */
async function temporaryPasswordDelivery() {
  await send('Page.navigate', { url: `${applicationURL}/admin/users/${targetUser.uid}` })
  await until(
    "Array.from(document.querySelectorAll('button')).some(button => button.textContent.trim() === '登录与安全')",
  )
  await click('登录与安全')
  const password = "document.querySelector('input[autocomplete=new-password]')"
  await until(password)
  await input(password, 'synthetic-browser-password')
  confirmDiscard = true
  await click('启用临时密码')
  const issued = "document.querySelector('.one-time-secret input[readonly]')"
  await until(issued)
  assert.equal(await evaluate(`${issued}.value`), 'synthetic-browser-password')
  assert.equal(await evaluate(`${password}.value`), '')

  await evaluate(
    "Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async value => { window.copiedFixturePassword = value } } })",
  )
  await click('复制')
  await until("window.copiedFixturePassword === 'synthetic-browser-password'")
  await click('已保存，关闭')
  await until(`!${issued}`)
  await input(password, 'second-synthetic-browser-password')
  await click('替换临时密码')
  await until(issued)
  await click('用户资料')
  await until("document.querySelector('#managed-account-security')?.hidden")
  await click('登录与安全')
  await until(password)
  assert.equal(await evaluate(`${issued}.value`), 'second-synthetic-browser-password')
  assert.equal(await evaluate(`${password}.value`), '')
  await click('已保存，关闭')
  await click('确认关闭')
  await until(`!${issued}`)
}

/** 验证凭据收集块替换操作，并保护路由的启动 */
async function oneTimeCredentialDelivery() {
  for (const page of [
    { path: '/tokens', name: '令牌名称', create: '创建令牌', modal: true },
    { path: '/admin/credentials', name: '凭证名称', create: '创建凭证', modal: false },
  ]) {
    await send('Page.navigate', { url: `${applicationURL}${page.path}` })
    if (page.modal) {
      await until("document.querySelector('[data-open-create-token]:enabled')")
      await evaluate("document.querySelector('[data-open-create-token]').click()")
    }
    const field = labelledInput(page.name)
    await until(field)
    await input(field, 'Browser credential')
    if (page.modal) {
      await evaluate("document.querySelector('dialog[open] button[type=submit]').click()")
    } else {
      await click(page.create)
    }
    const secret = 'document.querySelector(".one-time-secret input[readonly]")'
    await until(secret)
    const original = await evaluate(`${secret}.value`)

    assert.ok(original.startsWith('synthetic-'))
    // 凭据明文还在展示时禁止重复创建
    const triggerSelector = page.modal
      ? "document.querySelector('[data-open-create-token]')"
      : `Array.from(document.querySelectorAll('button')).find(button => button.textContent.trim() === ${JSON.stringify(page.create)})`
    assert.equal(await evaluate(`${triggerSelector}.disabled`), true)
    const count = issuedCredentials.length
    await evaluate(`${triggerSelector}.click()`)
    assert.equal(issuedCredentials.length, count)

    confirmDiscard = false
    const beforePrompts = prompts.length
    await evaluate('document.querySelector("a[href=\\"/profile\\"]").click()')
    await until(() => prompts.length > beforePrompts)
    assert.equal(await evaluate('window.location.pathname'), page.path)
    assert.equal(await evaluate(`${secret}.value`), original)
    await click('已保存，关闭')
    await click('确认关闭')
    await until(`!${secret}`)
    await evaluate('document.querySelector("a[href=\\"/profile\\"]").click()')
    await until('window.location.pathname === "/profile"')
  }
}

/** 使用 Unicode 输入检查新密码的本地有效性和可见性 */
async function passwordLength() {
  await send('Page.navigate', { url: applicationURL + '/security' })
  await until("document.querySelector('section[aria-labelledby=security-password-title] summary')")
  const editor =
    "document.querySelector('section[aria-labelledby=security-password-title] details')"
  if (!(await evaluate(`${editor}.open`))) await pointerClick(`${editor}.querySelector('summary')`)
  const field = "document.querySelector('input[autocomplete=new-password]')"
  await until(field)
  const minimum = publicConfig.password_min_length
  for (const [value, expected] of [
    ['🔑'.repeat(Math.ceil(minimum / 2)), String(minimum)],
    ['字'.repeat(43), '128'],
  ]) {
    await input(field, value)
    await until(`${field}.validationMessage.includes('${expected}')`)
    assert.equal(await evaluate(`${field}.checkValidity()`), false)
    assert.ok((await evaluate(`${field}.closest('label').innerText`)).includes(expected))
  }
  await input(field, '🔑'.repeat(32))
  await until(`${field}.checkValidity()`)
  assert.equal(await evaluate(`${field}.value`), '🔑'.repeat(32))
}

/** 在注册按钮打开设备提示之前，检查通行密钥名称边界 */
async function passkeyNameLength() {
  const section = 'document.querySelector("section[aria-labelledby=security-passkeys-title]")'
  const name = `${section}.querySelector('input')`
  await until(name)
  const boundary = '𠀀'.repeat(80)
  await evaluate(`${name}.select()`)
  await send('Input.insertText', { text: boundary })
  assert.equal(await evaluate(`${name}.value`), boundary)
  assert.equal(await evaluate(`${name}.validity.valid`), true)

  await input(name, 'a'.repeat(81))
  const rejected = await evaluate(`(() => {
    let invalid = false
    ${name}.addEventListener('invalid', () => { invalid = true }, { once: true })
    ${section}.querySelector('button.btn-primary').click()
    return invalid
  })()`)
  assert.equal(rejected, true)
}

/** 验证渲染的安全操作是否保留了个人资料草稿，并允许其下一次保存 */
async function securityDraftRefresh() {
  await send('Page.navigate', { url: `${applicationURL}/admin/users/${targetUser.uid}` })
  const name = labelledInput('昵称')
  await until(name)
  const nickname = '𠀀'.repeat(80)
  await evaluate(`(${name}).select()`)
  await send('Input.insertText', { text: nickname })
  assert.equal(await evaluate(`(${name}).value`), nickname)
  assert.equal(await evaluate(`(${name}).checkValidity()`), true)
  await input(name, 'a'.repeat(81))
  assert.equal(await evaluate(`(${name}).checkValidity()`), false)
  await input(name, nickname)

  await click('登录与安全')
  confirmDiscard = true
  await click('停用账号')
  await until(() => targetUser.disabled === true)
  await until(
    "Array.from(document.querySelectorAll('button')).some(button => button.textContent.trim() === '恢复账号' && !button.disabled)",
  )
  await click('用户资料')
  await until(name)
  assert.equal(await evaluate(`(${name}).value`), nickname)
  await click('保存资料')
  await until(() => targetUser.display_name === nickname)
}

/** 验证嵌套账号创建和恢复操作能够保留其字段，直到明确继续操作 */
async function accountCreationRecovery() {
  creationVerified = false
  await send('Page.navigate', { url: `${applicationURL}/admin/users` })
  await until(
    "Array.from(document.querySelectorAll('button')).some(button => button.textContent.trim() === '创建用户')",
  )
  await click('创建用户')
  const editor = 'document.querySelector("dialog[aria-labelledby=create-user-title]")'
  await until(`${editor}.open`)
  const email = labelledInput('邮箱', editor)
  await input(labelledInput('昵称', editor), 'Browser created account')
  await input(email, 'browser-created@example.test')
  await evaluate(`${editor}.querySelector('input[type=checkbox]').click()`)
  await click('创建用户', 'dialog[aria-labelledby=create-user-title] button')
  const auth = 'document.querySelector("dialog[aria-labelledby=reauthentication-title]")'
  await until(`${auth}.open`)
  await checkVerificationLayout(auth)

  assert.equal(await evaluate('document.querySelectorAll("dialog[open]").length'), 2)
  assert.equal(await evaluate(`(${email}).value`), 'browser-created@example.test')
  assert.equal(createdUsers.length, 0)
  assert.equal(await evaluate(`${auth}.contains(document.activeElement)`), true)
  await input(labelledInput('当前密码', auth), 'synthetic-verification-password')
  await click('确认身份', 'dialog[aria-labelledby=reauthentication-title] button')
  await until(
    `Array.from(${auth}.querySelectorAll('button')).some(button => button.textContent.trim() === '继续原操作')`,
  )
  assert.equal(createdUsers.length, 0)
  await click('继续原操作', 'dialog[aria-labelledby=reauthentication-title] button')
  await until(() => createdUsers.length === 1)
  await until('document.querySelectorAll("dialog[open]").length === 0')
  assert.equal(createdUsers[0].email, 'browser-created@example.test')
  await until("document.querySelector('.one-time-secret input[readonly]')")
  assert.equal(
    await evaluate("document.querySelector('.one-time-secret input[readonly]').value"),
    'synthetic-created-password',
  )
}

/** 验证初始密码以防止重复发放，并能在取消的路线出发后仍然有效 */
async function initialPasswordCollection() {
  const secret = "document.querySelector('.one-time-secret input[readonly]')"
  assert.equal(
    await evaluate(
      "Array.from(document.querySelectorAll('button')).find(button => button.textContent.trim() === '创建用户').disabled",
    ),
    true,
  )
  const count = createdUsers.length
  await click('创建用户')
  assert.equal(createdUsers.length, count)
  confirmDiscard = false
  const before = prompts.length
  await evaluate('document.querySelector("a[href=\\"/profile\\"]").click()')
  await until(() => prompts.length > before)

  assert.equal(await evaluate('window.location.pathname'), '/admin/users')
  assert.equal(await evaluate(`${secret}.value`), 'synthetic-created-password')
  await click('已保存，关闭')
  await click('确认关闭')
  await until(`!${secret}`)

  // 对从账号详细信息中颁发的密码应用相同的集合保护机制
  await send('Page.navigate', { url: `${applicationURL}/admin/users/${targetUser.uid}` })
  await until(
    "Array.from(document.querySelectorAll('button')).some(button => button.textContent.trim() === '登录与安全')",
  )
  await click('登录与安全')
  confirmDiscard = true
  await click('重置密码')
  await until(secret)

  assert.equal(await evaluate(`${secret}.value`), 'synthetic-reset-password')
  assert.equal(
    await evaluate(
      "Array.from(document.querySelectorAll('button')).find(button => button.textContent.trim() === '重置密码').disabled",
    ),
    true,
  )
  await click('重置密码')
  assert.equal(issuedPasswords.length, 1)
  confirmDiscard = false
  const resetPrompts = prompts.length
  await evaluate('document.querySelector("a[href=\\"/profile\\"]").click()')
  await until(() => prompts.length > resetPrompts)
  assert.equal(await evaluate(`${secret}.value`), 'synthetic-reset-password')
  await click('已保存，关闭')
  await click('确认关闭')
  await until(`!${secret}`)
}

/** 验证邀请草案在请求后仍然有效，并且发出的邀请可以被撤销 */
async function invitationDraft() {
  await send('Page.navigate', { url: `${applicationURL}/admin/users` })
  await until(
    "Array.from(document.querySelectorAll('summary')).some(summary => summary.textContent.trim() === '通过邮件邀请注册')",
  )
  await evaluate(
    "Array.from(document.querySelectorAll('summary')).find(summary => summary.textContent.trim() === '通过邮件邀请注册').click()",
  )
  const email = labelledInput('邮箱')
  const name = labelledInput('昵称')
  await input(email, 'first-browser@example.test')
  await input(name, 'First browser invitation')
  heldPath = '/admin/invitations'
  heldMethod = 'POST'

  await click('发送邀请')
  await until(() => heldMutation !== null)
  await input(email, 'later-browser@example.test')
  await input(name, 'Later browser invitation')
  const request = heldMutation
  heldMutation = null
  heldPath = ''
  await fulfil(request)
  await until(
    "Array.from(document.querySelectorAll('button')).some(button => button.textContent.trim() === '发送邀请' && !button.disabled)",
  )
  assert.equal(await evaluate(`(${email}).value`), 'later-browser@example.test')
  assert.equal(await evaluate(`(${name}).value`), 'Later browser invitation')
  assert.equal(invitations.at(-1).email, 'first-browser@example.test')

  // 撤销较新的邀请，保留列表中的早期邀请
  await click('发送邀请')
  await until(`(${email}).value === ''`)
  assert.equal(invitations.at(-1).email, 'later-browser@example.test')
  const revoke =
    'document.querySelector(\'button[aria-label="撤销发给 later-browser@example.test 的邀请"]\')'
  await until(revoke)
  const previous = confirmDiscard
  try {
    confirmDiscard = true
    await evaluate(`${revoke}.click()`)
    await until(() => pendingInvitations.length === 1)
    await until(`!${revoke}`)
    assert.equal(pendingInvitations[0].email, 'first-browser@example.test')
  } finally {
    confirmDiscard = previous
  }
}

/** 验证委托的注册和移除操作，同时更新父对象而不丢失其凭据 */
async function delegationMode() {
  await send('Page.navigate', { url: `${applicationURL}/admin/clients/delegated-client?tab=mini` })
  const secret = labelledInput('AppSecret')
  await until(secret)
  await input(labelledInput('AppID'), 'draft-direct-app')
  await input(secret, 'synthetic-retained-direct-secret')
  await evaluate(
    "Array.from(document.querySelectorAll('summary')).find(summary => summary.textContent.trim() === '第三方平台授权接入').click()",
  )
  await click('登记小程序')
  const editor =
    "Array.from(document.querySelectorAll('dialog[open]')).find(dialog => dialog.textContent.includes('预期小程序 AppID'))"
  await until(editor)
  await input(labelledInput('预期小程序 AppID', `(${editor})`), 'delegated-fixture-app')

  await click('登记')
  await until(() => delegatedConnections.length === 1)
  await until(`!${secret}`)
  confirmDiscard = true
  await click('删除登记')
  await until(secret)
  assert.equal(await evaluate(`(${secret}).value`), 'synthetic-retained-direct-secret')
  assert.equal(await evaluate(`(${labelledInput('AppID')}).value`), 'draft-direct-app')
  await click('← 返回应用管理', 'a')
  await until('window.location.pathname === "/admin/clients"')
}

/** 构建一种浏览器表达式，用于报告页面内容是否显示具有确切给定文本的元素 */
function visibleText(text) {
  const shown = `element.textContent.trim() === ${JSON.stringify(text)} && element.getClientRects().length`
  return `Array.from(document.querySelectorAll('main *')).some(element => !element.children.length && ${shown})`
}

/** 使用原生输入控件键入达到长度上限的 Unicode 搜索词，验证目录收到完整内容 */
async function unicodeDirectorySearch(search) {
  const term = '𠀀'.repeat(200)
  await evaluate(`${search}.focus()`)
  await send('Input.insertText', { text: term })
  assert.equal(await evaluate(`Array.from(${search}.value).length`), 200)
  assert.equal(await evaluate(`${search}.checkValidity()`), true)
  await click('查询')
  await until(`new URLSearchParams(location.search).get('q') === ${JSON.stringify(term)}`)
  assert.equal(listQueries.at(-1).query.q, term)

  await evaluate(`${search}.select()`)
  await send('Input.insertText', { text: 'q\u2028' + 'q'.repeat(198) })
  assert.equal(await evaluate(`${search}.checkValidity()`), true)
  await send('Input.insertText', { text: 'q' })
  assert.equal(await evaluate(`${search}.validity.patternMismatch`), true)
}

/** 验证有界应用分页、地址链接搜索以及从详细信息页面返回导航功能 */
async function applicationDirectoryNavigation() {
  const path = '/admin/clients'
  const query = 'tab=wechat_mini&sort=name_ascending&page=2'
  await send('Page.navigate', { url: `${applicationURL}${path}?${query}` })
  await until(visibleText('Support application 26'))
  assert.deepEqual(listQueries.at(-1), {
    path,
    query: { page: '2', sort: 'name_ascending', application_type: 'wechat_mini' },
  })

  const search = "document.querySelector('main input[type=search]')"
  await unicodeDirectorySearch(search)
  const applied = "new URLSearchParams(location.search).get('q') === 'Browser application'"
  await input(search, 'Browser application')
  await click('查询')
  await until(`(${applied}) && ${visibleText('Browser application')}`)
  assert.deepEqual(listQueries.at(-1).query, {
    page: '1',
    q: 'Browser application',
    sort: 'name_ascending',
    application_type: 'wechat_mini',
  })
  await click('Browser application', 'a')
  await until('location.pathname === "/admin/clients/test-client"')
  await click('← 返回应用管理', 'a')
  await until(`location.pathname === "${path}" && (${applied})`)
  await until(visibleText('Browser application'))

  const before = listQueries.length
  await click('动态应用接入')
  await until("new URLSearchParams(location.search).get('tab') === 'dynamic'")
  assert.equal(listQueries.length, before)
}

/** 验证搜索或分页 impersonation picker 时，所选的目标和原因是否保持不变 */
async function impersonationApplicationPicker() {
  const path = `/admin/users/${targetUser.uid}?tab=impersonation`
  await send('Page.navigate', { url: `${applicationURL}${path}` })
  const selector = "document.querySelector('form select[required]')"
  await until(`${selector}?.querySelector('option[value="support-app-1"]')`)
  assert.deepEqual(listQueries.at(-1).query, {
    page: '1',
    disabled: 'false',
    allow_impersonation: 'true',
  })
  await evaluate(`
    ${selector}.value = 'support-app-1'
    ${selector}.dispatchEvent(new Event('change', { bubbles: true }))
  `)
  const reason = labelledInput('操作原因或工单编号')
  await until(reason)
  await input(reason, 'Support case')
  await click('下一页')
  await until(`${selector}.querySelector('option[value="support-app-26"]')`)
  assert.equal(await evaluate(`${selector}.value`), 'support-app-1')
  assert.equal(await evaluate(`(${reason}).value`), 'Support case')

  await input("document.querySelector('main input[type=search]')", 'Support application 26')
  await click('查询')
  await until(() => listQueries.at(-1).query.q === 'Support application 26')
  assert.equal(await evaluate(`${selector}.value`), 'support-app-1')
  assert.equal(await evaluate(`(${reason}).value`), 'Support case')
}

/** 验证在草案生效期间，旧的支持访问权限仍可以被撤销 */
async function impersonationHistory() {
  const history = `Array.from(document.querySelectorAll('main h3'))
    .find(heading => heading.textContent.trim() === '模拟访问历史')?.parentElement`
  await until(`(${history})?.textContent.includes('Current support access')`)
  await evaluate(`Array.from((${history}).querySelectorAll('button'))
    .find(button => button.textContent.trim() === '下一页').click()`)
  await until(`(${history})?.textContent.includes('Earlier support access')`)
  assert.equal(await evaluate(`(${history}).textContent.includes('撤销模拟访问')`), true)
  assert.equal(await evaluate(`(${labelledInput('操作原因或工单编号')}).value`), 'Support case')
}

/** 验证管理列表是否包含已退役的凭据 */
async function managementCredentialHistory() {
  await send('Page.navigate', { url: `${applicationURL}/admin/credentials` })
  const headings = "Array.from(document.querySelectorAll('main article h2'))"
  await until(`${headings}.some(heading => heading.textContent.includes('Current worker 0'))`)
  await click('下一页')
  await until(
    `${headings}.some(heading => heading.textContent.includes('Previous management credential'))`,
  )
}

/** 验证列表读取失败后可重试，重新打开同一地址可恢复该列表 */
async function listReadRecovery() {
  unavailablePath = '/admin/users'
  listQueries.length = 0
  await send('Page.navigate', { url: `${applicationURL}/admin/users?q=target&admin=false&page=2` })
  await until(visibleText('重新加载'))
  assert.equal(await evaluate(visibleText('没有找到符合条件的用户')), false)
  assert.equal(
    await evaluate("document.querySelector('main').textContent.includes('服务暂时不可用')"),
    true,
  )

  // 重试功能会读取地址名称页面并显示它
  unavailablePath = ''
  await click('重新加载')
  await until(visibleText(targetUser.display_name))
  assert.deepEqual(listQueries.at(-1).query, { page: '2', q: 'target', admin: 'false' })
  assert.equal(await evaluate('window.location.search'), '?q=target&admin=false&page=2')

  // 记录页面会返回到之前显示的列表
  await click('查看详情', 'a')
  await until(`window.location.pathname === '/admin/users/${targetUser.uid}'`)
  const back =
    "Array.from(document.querySelectorAll('a')).find(link => link.textContent.trim() === '← 返回用户管理')"
  await until(back)
  await evaluate(`${back}.click()`)
  await until("window.location.pathname === '/admin/users'")
  assert.equal(await evaluate('window.location.search'), '?q=target&admin=false&page=2')
  await until(visibleText(targetUser.display_name))
}

/** 验证审计日志中列出的事件，标记拒绝情况，关联各方，并从地址中过滤数据 */
async function auditLogReading() {
  listQueries.length = 0
  await send('Page.navigate', { url: `${applicationURL}/admin/audit?outcome=failure` })
  const rows = "Array.from(document.querySelectorAll('table.data-table tbody tr'))"
  await until(`${rows}.length === 2`)
  assert.deepEqual(listQueries.at(-1).query, { page: '1', outcome: 'failure' })

  const refused = `${rows}[0]`
  const signedIn = `${rows}[1]`
  assert.equal(
    await evaluate(`${refused}.querySelector('td:nth-child(2) span').textContent.trim()`),
    '登录请求被拒绝',
  )
  assert.equal(await evaluate(`${refused}.classList.contains('bg-error-soft')`), true)
  assert.equal(await evaluate(`${signedIn}.classList.contains('bg-error-soft')`), false)
  assert.equal(
    await evaluate(`${signedIn}.querySelector('td:nth-child(4) a').getAttribute('href')`),
    `/admin/users/${targetUser.uid}`,
  )
  assert.equal(
    await evaluate(`${signedIn}.querySelector('td:nth-child(6) a').getAttribute('href')`),
    '/admin/clients/test-client',
  )

  // 事件过滤器按组提供指定的事件，并将选择结果写入指定地址
  const filter = "document.querySelector('form select')"
  assert.equal(await evaluate(`${filter}.querySelector('optgroup').label`), '登录与验证')
  await evaluate(
    `(() => { const select = ${filter}; select.value = 'auth.login'; select.dispatchEvent(new Event('change', { bubbles: true })) })()`,
  )
  await click('查询')
  await until(() => listQueries.at(-1).query.event === 'auth.login')
  await until("new URLSearchParams(window.location.search).get('event') === 'auth.login'")
  assert.equal(
    await evaluate("new URLSearchParams(window.location.search).get('outcome')"),
    'failure',
  )
}

/** 检查授权页的品牌展示，并在同一个授权请求内切换系统和手动主题 */
async function checkConsentBranding(applicationName) {
  assert.equal(await evaluate(`document.querySelectorAll('a[href="/"] img').length`), 1)
  const content = await evaluate("document.querySelector('main').innerText")
  assert.equal(content.split(applicationName).length - 1, 1)
  const image = "document.querySelector('main h1 img')"
  const appearance = "document.querySelector('button[aria-label=外观]')"

  /** 等页面换色且新图片加载完成，再核对浏览器选中的资源 */
  async function expectLogo(scheme, url) {
    await until(`document.documentElement.style.colorScheme === ${JSON.stringify(scheme)}`)
    assert.equal(await evaluate(`${image}?.src`), url)
    await until(`${image}?.complete && ${image}.naturalWidth > 0`)
    assert.equal(await evaluate(`${image}.currentSrc`), url)
  }

  // 先跟随系统进入暗色，再从页面的外观菜单切到亮色
  await send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-color-scheme', value: 'dark' }],
  })
  try {
    await expectLogo('dark', applicationBranding.dark_logo_url)
    await evaluate(`${appearance}.click()`)
    await click('亮色模式')
    await expectLogo('light', applicationBranding.logo_url)
  } finally {
    await evaluate(`${appearance}.click()`)
    await click('跟随系统')
    await send('Emulation.setEmulatedMedia', { features: [] })
  }
}

/** 验证授权同意，取消被替代的读取操作，并丢弃后期发生的变更结果 */
async function consentQueries() {
  for (const page of ['authorize', 'device']) {
    const prefix = page === 'device' ? 'device.' : ''
    const protocol = page === 'device' ? 'device' : 'oidc'
    const [first, second, third] = ['first', 'second', 'third'].map(
      (word) => prefix + word.padEnd(43, 'a'),
    )

    // 在交互首次被读取到页面之前进行替换
    heldPath = `/${protocol}/interaction/${first}`
    heldMethod = 'GET'
    await send('Page.navigate', { url: `${applicationURL}/${page}?request=${first}` })
    await until(() => heldMutation !== null)
    const checking = `[...document.querySelectorAll('p[role="status"]')].some(node => node.textContent.includes('正在确认授权请求'))`
    await until(checking)
    await evaluate(
      `document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$router.push('/${page}?request=${second}')`,
    )
    await until(`document.querySelector('h1')?.textContent.includes('${second}')`)
    assert.equal(await evaluate(checking), false)
    if (page === 'authorize') await checkConsentBranding(second)

    const firstRead = heldMutation
    heldMutation = null
    heldPath = ''
    assert.ok(firstRead.networkId)
    await until(() => cancelledRequests.has(firstRead.networkId))
    assert.equal(await evaluate('window.location.pathname'), `/${page}`)
    assert.equal(
      await evaluate(`document.querySelector('h1').textContent.includes('${second}')`),
      true,
    )

    // 在之前的决策返回之前，需要再次进行交互
    if (page === 'device') await evaluate("document.querySelector('input[type=checkbox]').click()")
    heldPath = `/${protocol}/interaction/${second}`
    heldMethod = 'POST'

    await click(page === 'device' ? '确认登录' : '同意并继续')
    await until(() => heldMutation !== null)
    await evaluate(
      `document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$router.push('/${page}?request=${third}')`,
    )
    await until(`document.querySelector('h1')?.textContent.includes('${third}')`)
    const oldConsent = heldMutation
    heldMutation = null
    heldPath = ''
    await fulfil(oldConsent)
    await new Promise((resolve) => setTimeout(resolve, 200))
    assert.equal(await evaluate('window.location.pathname'), `/${page}`)
    assert.equal(
      await evaluate(`document.querySelector('h1').textContent.includes('${third}')`),
      true,
    )
    if (page === 'device')
      assert.equal(await evaluate("document.querySelector('input[type=checkbox]').checked"), false)
  }
}

/** 验证后续的路由器导航不会将已移除的凭据恢复至浏览器历史记录中 */
async function scrubbedCredentials() {
  const fixtures = [
    { path: '/link#token=fixture-email-token', address: '/link', secret: 'fixture-email-token' },
    { path: '/device?user_code=BCDF-GHJK', address: '/device', secret: 'BCDF-GHJK' },
  ]
  for (const fixture of fixtures) {
    await send('Page.navigate', { url: applicationURL + fixture.path })
    await until(
      `window.location.pathname === "${fixture.address}" && !window.location.search && !window.location.hash`,
    )
    if (fixture.address === '/device') {
      await until('document.querySelector(\'input[maxlength="20"]\')')

      assert.equal(
        await evaluate('document.querySelector(\'input[maxlength="20"]\').value'),
        fixture.secret,
      )
    }
    await evaluate(
      "document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$router.push('/login')",
    )
    await until('window.location.pathname === "/login"')
    const { entries, currentIndex } = await send('Page.getNavigationHistory')
    assert.equal(new URL(entries[currentIndex - 1].url).pathname, fixture.address)
    assert.ok(!entries[currentIndex - 1].url.includes(fixture.secret))
  }
}

try {
  await send('Page.enable')
  await send('Runtime.enable')
  await send('Network.enable')
  // 中文交互断言也覆盖没有携带语言参数的页面跳转
  const { userAgent } = await send('Browser.getVersion')
  await send('Emulation.setUserAgentOverride', { userAgent, acceptLanguage: 'zh-CN' })
  await send('Fetch.enable', { patterns: [{ urlPattern: `${apiOrigin}/*` }] })
  await send('Emulation.setDeviceMetricsOverride', {
    width: 390,
    height: 844,
    deviceScaleFactor: 1,
    mobile: false,
  })
  await send('Page.navigate', {
    url: `${applicationURL}/admin/clients/test-client?tab=mini&ui_locales=zh-CN`,
  })
  await navigation()
  await miniProgramDraft()
  await administrativeDrafts()
  await deletionRecovery()
  await temporaryPasswordDelivery()
  await oneTimeCredentialDelivery()
  await managementCredentialHistory()
  await applicationDirectoryNavigation()
  await impersonationApplicationPicker()
  await impersonationHistory()
  await securityDraftRefresh()
  await passwordLength()
  await passkeyNameLength()
  await accountCreationRecovery()
  await initialPasswordCollection()
  await invitationDraft()
  await delegationMode()
  await listReadRecovery()
  await auditLogReading()
  await consentQueries()
  await scrubbedCredentials()
  await selectorFocus()
  await authenticationRestart()
  await signInGuidance()
  await pendingAuthorisationReturn()
  await personalProfileDeparture()
  await contactRegionMenus()
  await preferredSignInJourney()
  assert.deepEqual(failures, [])
  process.stdout.write('Browser account and administration interaction checks passed\n')
} finally {
  clearInterval(confirmations)
  socket.close()
}
