import assert from 'node:assert/strict'

const origin = process.env.CERUNITE_BROWSER_APP || 'http://127.0.0.1:18970'
const debuggerOrigin = process.env.CERUNITE_BROWSER_DEBUGGER || 'http://127.0.0.1:18972'
const apiOrigin = process.env.CERUNITE_BROWSER_API || 'http://localhost:8080'
const pages = await (await fetch(debuggerOrigin + '/json')).json()
const target = pages.find((page) => page.type === 'page')
assert.ok(target, 'an isolated browser page is required')
const socket = new WebSocket(target.webSocketDebuggerUrl)
await new Promise((resolve) => socket.addEventListener('open', resolve, { once: true }))
const responses = new Map()
const failures = []
let sequence = 0
let rejectedField = ''
let held = null
let hold = false
let mutations = 0
const connectorSaves = []

/** 向隔离的浏览器发送一个相关的命令 */
function send(method, params = {}) {
  const id = ++sequence
  return new Promise((resolve, reject) => {
    responses.set(id, { resolve, reject })
    socket.send(JSON.stringify({ id, method, params }))
  })
}

/** 为两种创作语言创建独立的合成模板组 */
function templates() {
  return Object.fromEntries(
    ['en', 'fr'].map((language) => [
      language,
      Object.fromEntries(
        ['register', 'login', 'reset', 'contact', 'security'].map((purpose) => [
          purpose,
          { template_id: '', sign_name: '', parameters: {}, parameter_order: [] },
        ]),
      ),
    ]),
  )
}

const mail = {
  en: { subject: 'Verify', body: '{{code}}' },
  fr: { subject: 'Verification', body: '{{code}}' },
}
const user = { uid: 'validation-fixture', display_name: 'Validation fixture', admin: true }
const settings = {
  revision: 1,
  brand_name: 'Validation fixture',
  brand_name_i18n: { fr: 'Marque' },
  brand_tagline: '',
  brand_tagline_i18n: {},
  default_locale: 'en',
  registration: true,
  brand_logo_url: '',
  brand_logo_light_url: '',
  brand_favicon_url: '',
  terms_url: '',
  privacy_url: '',
  sms_enabled: false,
  avatar_upload_enabled: false,
  password_min_length: 12,
  block_words: [],
  allowed_email_domains: [],
  blocked_email_domains: [],
  min_length: 12,
  min_classes: 3,
  password_max_age_days: 0,
  lockout_attempts: 10,
  lockout_minutes: 10,
  lockout_window_minutes: 15,
  account_session_minutes: 43200,
  admin_session_minutes: 120,
  retention_batch: 5000,
  message_routes: { email: {}, sms: {} },
  message_priority: { email: [], sms: [] },
  sms_templates: templates(),
  code_mail_templates: mail,
}
const application = {
  revision: 0,
  client_id: 'validation-client',
  name: 'Validation application',
  name_i18n: { fr: 'Application' },
  kind: 'confidential',
  application_type: 'traditional_web',
  redirect_uris: ['https://app.example.test/callback'],
  post_logout_redirect_uris: [],
  allowed_scopes: ['openid'],
  access_token_seconds: 600,
  id_token_seconds: 600,
  refresh_token_days: 30,
  max_session_age_seconds: 0,
  branding: {},
  messaging: {
    routes: { email: {}, sms: {} },
    sms_templates: templates(),
    code_mail_templates: mail,
  },
}

const connectors = {
  items: [
    {
      id: 'hook',
      kind: 'webhook',
      capability: 'webhook',
      name: 'Events hook',
      enabled: false,
      revision: 2,
      configuration: {
        endpoint: 'https://hooks.example.test/receive',
        events: ['auth.login', 'auth.removed'],
      },
      configured_secrets: ['signing_secret'],
    },
    {
      id: 'mail',
      kind: 'smtp',
      capability: 'email',
      name: 'Mail relay',
      enabled: false,
      revision: 4,
      configuration: { host: 'mail.example.test', port: 587, tls: 'starttls' },
      configured_secrets: ['password'],
    },
  ],
  drivers: [
    {
      kind: 'webhook',
      capability: 'webhook',
      label: 'Event webhook',
      fields: [
        { key: 'endpoint', label: 'HTTPS endpoint', type: 'text', required: true },
        {
          key: 'events',
          label: 'Subscribed events',
          type: 'events',
          required: true,
          options: ['*', 'account.deleted', 'auth.login', 'auth.register'],
        },
        { key: 'signing_secret', label: 'Signing secret', type: 'secret', required: true },
      ],
    },
    {
      kind: 'smtp',
      capability: 'email',
      label: 'SMTP',
      fields: [
        { key: 'host', label: 'Host', type: 'text', required: true, destination: true },
        { key: 'port', label: 'Port', type: 'number', required: true, minimum: 1, maximum: 65535 },
        { key: 'tls', label: 'TLS', type: 'select', required: true, options: ['starttls'] },
        { key: 'password', label: 'Password', type: 'secret', required: false, transmitted: true },
      ],
    },
  ],
}

/** 提供第二页，其中包含较早的注销投递失败信息 */
function logoutHistory(query) {
  const page = Number(query.get('page') || '1')
  const result = {
    attempts: 1,
    updated_at: '2026-01-01T00:00:00Z',
    next_attempt_at: '2026-01-01T00:00:00Z',
  }
  const items =
    page === 1
      ? Array.from({ length: 25 }, (_, i) => ({
          ...result,
          id: 26 - i,
          state: 'delivered',
          last_result: 'ok',
        }))
      : [{ ...result, id: 1, state: 'failed', last_result: 'older-delivery-timeout' }]
  return { items, total: 26, page, page_size: 25 }
}

/** 仅向本地接口提供合成账号和配置数据 */
function fixture(path, query) {
  if (path === '/public/config')
    return { ...settings, account_url: origin, email_enabled: true, captcha: null }
  if (path === '/auth/session' || path === '/admin-auth/session')
    return { user, csrf_token: 'synthetic-csrf' }
  if (path === '/admin/clients/validation-client') return application
  if (path === '/admin/settings') return settings

  if (path === '/admin/connectors') {
    const ids = query.get('ids')?.split(',')
    const items = connectors.items.filter(
      (item) =>
        (!ids || ids.includes(item.id)) &&
        (query.get('category') !== 'messaging' || ['email', 'sms'].includes(item.capability)),
    )
    return {
      ...connectors,
      items,
      capability_counts: { webhook: 1, email: 1 },
      total: items.length,
      page: 1,
      page_size: 25,
    }
  }

  if (path === '/admin/signing-keys') return { keys: [] }
  if (path.endsWith('/logout-deliveries')) return logoutHistory(query)
  return {}
}

/** 提供一条合成 API 响应，不保留提交的请求体数据 */
async function fulfil(request) {
  const method = request.request.method
  const address = new URL(request.request.url)
  const path = address.pathname.replace(/^\/api\/v1/, '')
  if (path.startsWith('/admin/connectors/') && method === 'PATCH')
    connectorSaves.push(JSON.parse(request.request.postData))
  if (method === 'PATCH') {
    mutations++
    if (hold) {
      held = request
      return
    }
  }

  const rejected = method === 'PATCH' && rejectedField
  const status = rejected ? 400 : 200
  const envelope = rejected
    ? {
        code: 400,
        msg: 'Check this field / 请检查此字段',
        error_key: 'field_validation',
        data: { validation: { field: rejectedField } },
      }
    : { code: 200, data: method === 'OPTIONS' ? {} : fixture(path, address.searchParams) }

  // 返回具有相同凭据的 CORS 契约的有限错误信封
  await send('Fetch.fulfillRequest', {
    requestId: request.requestId,
    responseCode: status,
    responseHeaders: [
      { name: 'Content-Type', value: 'application/json' },
      { name: 'Access-Control-Allow-Origin', value: origin },
      { name: 'Access-Control-Allow-Credentials', value: 'true' },
      { name: 'Access-Control-Allow-Methods', value: 'GET, POST, PATCH, OPTIONS' },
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
    const pending = responses.get(message.id)
    responses.delete(message.id)
    if (message.error) pending?.reject(message.error)
    else pending?.resolve(message.result)
  } else if (message.method === 'Fetch.requestPaused') {
    void fulfil(message.params).catch((error) => failures.push(error))
  } else if (message.method === 'Page.javascriptDialogOpening') {
    void send('Page.handleJavaScriptDialog', { accept: true })
  } else if (message.method === 'Runtime.exceptionThrown') {
    failures.push(message.params.exceptionDetails.text)
  }
})

/** 验证浏览器断言或交互与渲染后的应用是否一致 */
async function evaluate(expression) {
  const result = await send('Runtime.evaluate', {
    expression,
    returnByValue: true,
    awaitPromise: true,
  })
  assert.equal(result.exceptionDetails, undefined, JSON.stringify(result.exceptionDetails))
  return result.result.value
}

/** 等待有界异步渲染或请求条件 */
async function until(condition) {
  const deadline = Date.now() + 30000
  while (Date.now() < deadline) {
    if (typeof condition === 'function' ? await condition() : await evaluate(condition)) return
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  assert.fail('browser validation condition timed out: ' + condition)
}

/** 使用其渲染的数据库模式绑定选择已知的测试字段 */
function field(name) {
  return `document.querySelector(${JSON.stringify(`[data-validation-field="${name}"]`)})`
}

const pageDescription = `JSON.stringify({
  address: location.pathname + location.search,
  messages: Array.from(document.querySelectorAll('[role=alert], [role=status]'))
    .map(element => element.textContent.trim().slice(0, 160)),
  fields: Array.from(document.querySelectorAll('[data-validation-field]'))
    .map(element => element.dataset.validationField).slice(0, 12),
})`

/** 描述了缺失字段的页面的地址、报告的消息以及渲染的字段 */
function pageSummary() {
  return evaluate(pageDescription)
}

/** 通过表单绑定所使用的相同输入事件来编辑一个原生字段 */
async function input(name, value) {
  if (!(await evaluate(`${field(name)} !== null`)))
    assert.fail(`field ${name} is not rendered\n${await pageSummary()}`)
  await evaluate(
    `{const input=${field(name)};input.value=${JSON.stringify(value)};input.dispatchEvent(new Event('input',{bubbles:true}));}`,
  )
}

/** 在配置字段的边界处，验证实际的 Unicode 条目及其本地有效性 */
async function checkCodePointLimit(name, maximum) {
  const control = field(name)
  const original = await evaluate(`${control}.value`)
  const boundary = '𠀀'.repeat(maximum)
  await evaluate(`${control}.select()`)
  await send('Input.insertText', { text: boundary })
  assert.equal(await evaluate(`${control}.value`), boundary)
  assert.equal(await evaluate(`${control}.validity.valid`), true)
  await input(name, 'x'.repeat(maximum + 1))
  assert.equal(await evaluate(`${control}.validity.valid`), false)
  await input(name, original)
  assert.equal(await evaluate(`${control}.validity.valid`), true)
}

/** 检查焦点、可见的字段反馈及其可访问的描述 */
async function focused(name) {
  await until(`document.activeElement?.dataset.validationField === ${JSON.stringify(name)}`)
  assert.equal(await evaluate(`${field(name)}.getAttribute('aria-invalid')`), 'true')
  assert.equal(await evaluate(`${field(name)}.getClientRects().length > 0`), true)
  assert.equal(
    await evaluate(
      `document.getElementById(${field(name)}.getAttribute('aria-describedby').split(' ').at(-1)).textContent.length > 0`,
    ),
    true,
  )
}

/** 通过原生约束处理提交真实形式，并关联其 Vue 监听器 */
async function submit() {
  await evaluate('document.querySelector("form[novalidate]").requestSubmit()')
}

/** 验证隐藏的本地控件、嵌套的服务器字段以及自定义的应用程序语言 */
async function applicationValidation() {
  await send('Page.navigate', { url: origin + '/admin/clients/validation-client?ui_locales=zh-CN' })
  await until(`${field('name')}?.value === 'Validation application'`)
  await checkCodePointLimit('description', 500)
  await checkCodePointLimit('name', 80)
  const before = mutations
  await input('name', 'Unsaved application')
  await input('access_token_seconds', '1')
  await submit()
  await focused('access_token_seconds')
  assert.equal(mutations, before)
  await input('access_token_seconds', '600')

  for (const name of [
    'branding.logo_url',
    'name_i18n.fr',
    'messaging.sms_templates.fr.security.parameters',
  ]) {
    rejectedField = name
    await submit()
    await focused(name)
  }
  assert.equal(await evaluate(`${field('name_i18n.fr')}.value`), 'Application')
}

/** 在桌面和手机上测量危险操作与语言编辑器中相邻控件的边界 */
async function applicationControlLayout() {
  const language = `document.querySelector('[data-validation-group~="branding.display_name"]')`
  for (const width of [1440, 1024, 390]) {
    await send('Emulation.setDeviceMetricsOverride', {
      width,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    })
    await send('Page.navigate', {
      url: origin + '/admin/clients/validation-client?ui_locales=zh-CN',
    })
    await until(`${field('disabled')}?.getClientRects().length`)
    const [rotate, remove] =
      await evaluate(`Array.from(${field('disabled')}.closest('section').querySelectorAll('button'),
      node => node.getBoundingClientRect().toJSON())`)
    assert.equal(rotate.top, remove.top)
    assert.equal(rotate.height, remove.height)
    assert.ok(rotate.right < remove.left && remove.right <= width)

    await press('品牌化')
    await until(`${language}?.getClientRects().length`)
    const [select, input, add] = await evaluate(`['select', 'input', 'button'].map(selector =>
      ${language}.querySelector(selector).getBoundingClientRect().toJSON())`)
    assert.equal(select.height, input.height)
    assert.equal(input.height, add.height)
    assert.equal(input.top, add.top)
    assert.ok(input.right < add.left && add.right <= width)
    if (width === 390) assert.ok(select.bottom < input.top)
    else assert.equal(select.top, input.top)
  }
  await send('Emulation.clearDeviceMetricsOverride')
}

/** 验证模板语言选择、本地 JSON 错误以及延迟响应的草案保留情况 */
async function messageValidation() {
  await send('Page.navigate', { url: origin + '/admin/messaging?ui_locales=en' })
  await until('document.querySelector("form[novalidate]") !== null')
  for (const name of ['code_mail_templates.fr.subject', 'sms_templates.fr.login.parameters']) {
    rejectedField = name
    await submit()
    await focused(name)
  }
  await input('sms_templates.fr.login.parameters', '{broken')
  const before = mutations
  await evaluate(
    `Array.from(document.querySelectorAll('[role=tab]')).find(button => button.textContent.trim() === 'Email templates').click()`,
  )
  await submit()
  await focused('sms_templates.fr.login.parameters')
  assert.equal(mutations, before)
  await input('sms_templates.fr.login.parameters', '{}')
  await checkCodePointLimit('sms_templates.fr.login.sign_name', 80)

  hold = true
  await submit()
  await until(() => held !== null)
  await input('sms_templates.fr.login.sign_name', 'Newer draft')
  await evaluate(`${field('sms_templates.fr.login.sign_name')}.focus()`)
  hold = false
  const pending = held
  held = null
  await fulfil(pending)
  await until('!document.querySelector("form[novalidate] button.btn-primary").disabled')
  assert.equal(
    await evaluate('document.activeElement.dataset.validationField'),
    'sms_templates.fr.login.sign_name',
  )
  assert.equal(await evaluate(`${field('sms_templates.fr.login.sign_name')}.value`), 'Newer draft')
  assert.equal(await evaluate('document.querySelectorAll("[aria-invalid=true]").length'), 0)
}

/** 在浏览器里清空纯文本，保存超过旧配额的 HTML，并检查空模板仍会被拦截 */
async function htmlOnlyMail() {
  rejectedField = ''
  await send('Page.navigate', { url: origin + '/admin/messaging?tab=email&ui_locales=en' })
  const body = 'code_mail_templates.en.body'
  const html = 'code_mail_templates.en.html'
  await until(`${field(body)}?.value === '{{code}}'`)
  const before = mutations
  await input(body, '')
  await submit()
  await focused(body)
  assert.equal(mutations, before)

  // 在实际表单中粘贴大型正文，检查输入和提交都不会截断内容
  const markup = '<p>{{code}}</p>' + 'A'.repeat(100 * 1024)
  await input(html, markup)
  await until(`!${field(body)}.required && ${field(html)}.checkValidity()`)
  assert.equal(await evaluate(`${field(html)}.value.length`), markup.length)
  await submit()
  await until(() => mutations === before + 1)
}

/** 验证身份设置约束和实际设置页面中的翻译品牌信息 */
async function settingsValidation() {
  await send('Page.navigate', { url: origin + '/admin/settings?ui_locales=en' })
  await until(`${field('min_length')}?.value === '12'`)
  const before = mutations
  await input('min_length', '5')
  await submit()
  await focused('min_length')
  assert.equal(mutations, before)
  await input('min_length', '12')

  // 在发送设置请求之前，必须纠正无效的会话和保留限制
  for (const [name, invalid, valid] of [
    ['account_session_minutes', '0', '43200'],
    ['admin_session_minutes', '1441', '120'],
    ['retention_batch', '99', '5000'],
  ]) {
    assert.equal(await evaluate(`${field(name)}.value`), valid)
    await input(name, invalid)
    await submit()
    await focused(name)
    assert.equal(mutations, before)
    await input(name, valid)
  }

  rejectedField = 'brand_name_i18n.fr'
  await submit()
  await focused('brand_name_i18n.fr')
  assert.equal(await evaluate(`${field('brand_name_i18n.fr')}.value`), 'Marque')
}

/** 点击根元素中第一个可见的控制选项 */
async function press(text, root = 'document') {
  await evaluate(`
    Array.from(${root}.querySelectorAll('button'))
      .find(button => button.textContent.trim() === ${JSON.stringify(text)} && button.getClientRects().length)
      .click()
  `)
}

/** 验证应用投递历史是否显示较旧的结果 */
async function logoutDeliveryHistory() {
  await send('Page.navigate', {
    url: origin + '/admin/clients/validation-client?tab=logout&ui_locales=en',
  })
  await until("document.querySelector('main')?.innerText.includes('Logout notification history')")
  await until("document.querySelector('main')?.innerText.includes('26 records')")
  await press('Next')
  await until("document.querySelector('main')?.innerText.includes('older-delivery-timeout')")
}

/** 验证事件选择、未分类事件的拒绝以及移动目的地所需的凭据 */
async function connectorConfiguration() {
  const editor = 'document.querySelector("dialog[aria-labelledby=connector-editor-title]")'
  const feedback = `${editor}.querySelector('[role=alert]')?.textContent || ''`
  await send('Page.navigate', { url: origin + '/admin/connectors?ui_locales=zh-CN' })
  await until(`!!document.body?.textContent.includes('Events hook')`)

  // 未分类的存储事件会被命名，并在被移除之前阻止保存
  await press('编辑')
  await until(`${editor}.open`)
  assert.equal(await evaluate(`${editor}.textContent.includes('auth.removed')`), true)
  await press('保存', editor)
  await until(`(${feedback}).includes('事件目录')`)
  assert.equal(connectorSaves.length, 0)
  await press('移除', editor)

  // 通过其组添加命名事件，并将选择以列表形式提交
  await evaluate(`(() => {
    const group = Array.from(${editor}.querySelectorAll('details'))
      .find(entry => entry.textContent.includes('auth.register'))
    group.open = true
    Array.from(group.querySelectorAll('label'))
      .find(label => label.textContent.trim() === 'auth.register')
      .querySelector('input').click()
  })()`)
  await press('保存', editor)
  await until(() => connectorSaves.length === 1)
  assert.deepEqual(connectorSaves[0].configuration.events, ['auth.login', 'auth.register'])
  assert.deepEqual(connectorSaves[0].secrets, {})
  await until(`!${editor}.open`)

  // 移动邮件主机需要再次使用存储的密码
  await evaluate(
    `Array.from(document.querySelectorAll('article')).find(card => card.textContent.includes('Mail relay')).querySelector('button').click()`,
  )
  await until(`${editor}.open`)
  const password = `${editor}.querySelector('input[type=password]')`
  assert.equal(await evaluate(`${password}.required`), false)
  await evaluate(`(() => {
    const host = ${editor}.querySelectorAll('input.input')[1]
    host.value = 'elsewhere.example.test'
    host.dispatchEvent(new Event('input', { bubbles: true }))
  })()`)
  await until(`${password}.required`)
  assert.equal(await evaluate(`${editor}.textContent.includes('目标地址已更改')`), true)
  await press('取消', editor)
}

try {
  await send('Page.enable')
  await send('Runtime.enable')
  await send('Fetch.enable', { patterns: [{ urlPattern: apiOrigin + '/*' }] })
  await connectorConfiguration()
  await applicationControlLayout()
  await applicationValidation()
  await logoutDeliveryHistory()
  await messageValidation()
  await htmlOnlyMail()
  await settingsValidation()
  assert.deepEqual(failures, [])
  process.stdout.write(
    'Passed real-browser configuration checks: connector events and credentials, native hidden fields, application tabs, authored languages, ' +
      'template parameters, accessible feedback and late-response draft preservation\n',
  )
} catch (error) {
  console.error(
    await evaluate(`({active:document.activeElement?.dataset.validationField,
    invalid:Array.from(document.querySelectorAll('input,select,textarea')).filter(x=>x.willValidate&&!x.validity.valid)
      .map(x=>({field:x.dataset.validationField,visible:!!x.getClientRects().length})),
    alerts:Array.from(document.querySelectorAll('[role=alert]')).map(x=>x.textContent)})`),
  )
  throw error
} finally {
  socket.close()
}
