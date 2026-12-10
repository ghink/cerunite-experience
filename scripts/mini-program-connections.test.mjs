import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as vue from 'vue'
import { loadSource, mountSetup } from './interaction-harness.mjs'
import {
  accountWorkspace,
  fixtureAccount,
  operations,
  rejection,
  settle,
} from './account-fixtures.mjs'
import { deferred } from './shell-fixtures.mjs'

const components = 'apps/account/app/components/'
const links = loadSource('apps/account/app/utils/platform-link.ts')
const application = { client_id: 'client', name: 'Client', kind: 'public', disabled: false }
const direct = { id: 'direct', access_mode: 'direct', app_id: 'own-app', status: 'active' }

/** 描述具有给定差异的测试数据应用委托连接 */
function delegation(changes = {}) {
  return {
    id: 'connection',
    name: 'Client',
    client_id: 'client',
    access_mode: 'delegated',
    platform: 'alipay',
    status: 'pending',
    app_id: 'fixture-app',
    component_app_id: 'component',
    authority_epoch: 2,
    authorized_at: null,
    ...changes,
  }
}

/** 构建存储的连接以及改变它们的操作 */
function connectionServer(initial = []) {
  const server = {
    rows: initial,
    provider: { platform: 'alipay', configured: true, component_app_id: 'component' },
  }
  /** 更改唯一委托连接的状态 */
  function state(status, changes = {}) {
    server.rows = [delegation({ ...server.rows[0], status, ...changes })]
    return {}
  }

  server.handlers = {
    /** 列出与平台配置相关的应用连接 */
    getAdminClientsByIdMiniPrograms: ({ query: { page } }) => ({
      items: structuredClone(server.rows.slice((page - 1) * 25, page * 25)),
      providers: [{ platform: 'wechat', configured: false, component_app_id: '' }, server.provider],
      page,
      page_size: 25,
      total: server.rows.length,
    }),

    /** 注册预期的小程序 */
    postAdminMiniPrograms: () => state('pending'),
    /** 激活已审核的连接 */
    postAdminMiniProgramsByIdActivate: () => state('active', { authorized_at: '2026-11-18' }),
    /** 本地断开连接 */
    postAdminMiniProgramsByIdDisconnect: () => state('revoked', { authorized_at: '2026-11-18' }),
    /** 移除注册 */
    deleteAdminMiniProgramsById: () => {
      server.rows = []
      return {}
    },
  }
  return server
}

/** 设置应用程序的小程序参数，并根据请求进行委托设置 */
function miniProgram(options = {}) {
  const server = connectionServer(options.rows)
  const workspace = accountWorkspace({
    user: fixtureAccount({ admin: true }),
    path: '/admin/clients/client',
    middleware: 'admin',
    answers: options.answers,
    handlers: { ...server.handlers, ...options.handlers },
  })
  const copied = []
  const globals = {
    ...workspace.globals,
    ...links,
    /** 评估一次翻译后的值表 */
    useTranslated: (factory) => factory(),

    /** 提供公共 API 地址 */
    useRuntimeConfig: () => ({ public: { apiBase: 'https://issuer.example.test' } }),
    /** 提供不随用户语言偏好变化的文本 */
    useContentText: () => ({
      /** 返回原创内容，保持不变 */
      text: (value) => value,
    }),
    navigator: {
      clipboard: {
        /** 记录复制的文本 */
        writeText: async (text) => copied.push(text),
      },
    },
  }

  const props = {
    active: true,
    application: options.application || application,
    platform: 'alipay',
  }
  const settings = mountSetup(`${components}MiniProgramSettings.vue`, globals, props)
  return { workspace, server, globals, settings, state: settings.state, copied, props }
}

/** 为已挂载的设置面板中的委托项进行挂载，这些委托项在发生变化时会再次被读取 */
function delegations(panel) {
  const props = vue.reactive({
    ...panel.props,
    connections: [],
    provider: panel.server.provider,
    refresh: reload,
  })
  /** 再次读取连接信息，并将被委托的连接信息添加到列表中 */
  async function reload() {
    await panel.state.changed()
    props.connections = panel.state.delegations.value
  }
  const list = mountSetup(`${components}MiniProgramConnections.vue`, panel.globals, props)

  list.state.editor.value = list.state.reviewer.value = {
    /** 忽略打开测试数据对话的请求 */
    showModal() {},
    /** 忽略关闭测试数据对话的请求 */
    close() {},
  }
  return { list, state: list.state, props, reload }
}

test('credentials keep their secret while they are saved, clear it afterwards, and leaving asks first', async () => {
  const saving = deferred()
  const panel = miniProgram({
    rows: [direct],
    answers: [false],
    handlers: {
      /** 在测试数据释放之前暂停保存 */
      postAdminClientsByIdMiniProgramsDirect: () => saving.promise,
    },
  })
  try {
    const state = panel.state
    await state.load()
    assert.equal(state.credentials.value.app_id, 'own-app')
    state.credentials.value.app_secret = 'synthetic-secret'
    assert.equal(state.formDraft.dirty.value, true)
    assert.equal(await panel.workspace.leave(), false)

    const request = state.save()
    await settle()
    assert.equal(state.credentials.value.app_secret, 'synthetic-secret')
    const sent = panel.workspace.calls.find(
      (call) => call.operation === 'postAdminClientsByIdMiniProgramsDirect',
    )
    assert.deepEqual(sent.params, { id: 'client' })
    assert.equal(sent.body.connection_id, 'direct')

    // 保存成功后，存储的凭据将替代原有的表单
    saving.resolve({})
    await request
    assert.equal(state.credentials.value.app_secret, undefined)
    assert.equal(state.formDraft.dirty.value, false)
    assert.equal(await panel.workspace.leave(), true)
    assert.equal(state.success.value, '小程序配置已保存。')
  } finally {
    panel.settings.close()
  }
})

test('connections that could not be read are a failure that can be repeated', async () => {
  let failing = true
  const panel = miniProgram({
    rows: [direct],
    handlers: {
      /** 在测试数据恢复服务之前一直失败 */
      getAdminClientsByIdMiniPrograms: () => {
        if (failing) throw rejection(503, { publicMessage: 'Unavailable' })
        return { items: [direct], providers: [], page: 1, page_size: 25, total: 1 }
      },
    },
  })
  try {
    const state = panel.state
    await state.load()
    assert.equal(state.inventory.error.value, 'Unavailable')
    assert.equal(state.inventory.loaded.value, false)
    assert.equal(state.connection.value, undefined)
    assert.equal(state.error.value, '')

    failing = false
    await state.load()
    assert.equal(state.inventory.loaded.value, true)
    assert.equal(state.connection.value.id, 'direct')
    assert.equal(state.provider.value, undefined)
  } finally {
    panel.settings.close()
  }
})

test('every change of a delegation is read again by the settings and never touches a credential draft', async () => {
  const panel = miniProgram()
  const child = delegations(panel)
  try {
    await child.reload()
    panel.state.credentials.value.app_id = 'draft-app'
    panel.state.credentials.value.app_secret = 'synthetic-draft-secret'
    assert.equal(child.state.canCreate.value, true)

    // 注册该应用预期的小程序
    child.state.open()
    child.state.appID.value = 'fixture-app'
    await child.state.create()
    const registered = panel.workspace.calls.find(
      (call) => call.operation === 'postAdminMiniPrograms',
    )
    assert.deepEqual(registered.body, {
      name: 'Client',
      platform: 'alipay',
      client_id: 'client',
      app_id: 'fixture-app',
    })
    assert.equal(panel.state.delegations.value.length, 1)
    assert.equal(child.state.canCreate.value, false)

    // 再次输入标识符并选择之前读取的纪元，以激活它
    child.state.review(child.props.connections[0])
    await child.state.activate()
    assert.equal(operations(panel.workspace).includes('postAdminMiniProgramsByIdActivate'), false)
    child.state.confirmedAppID.value = 'fixture-app'
    await child.state.activate()
    const activated = panel.workspace.calls.find(
      (call) => call.operation === 'postAdminMiniProgramsByIdActivate',
    )
    assert.deepEqual(activated.body, { app_id: 'fixture-app', authority_epoch: 2 })
    assert.equal(panel.state.delegations.value[0].status, 'active')

    await child.state.disconnect(child.props.connections[0])
    assert.equal(panel.state.delegations.value[0].status, 'revoked')
    child.props.connections = [delegation()]
    await child.state.removePending(child.props.connections[0])
    assert.deepEqual(panel.state.delegations.value, [])

    assert.equal(panel.state.credentials.value.app_id, 'draft-app')
    assert.equal(panel.state.credentials.value.app_secret, 'synthetic-draft-secret')
    assert.equal(panel.state.formDraft.dirty.value, true)
  } finally {
    child.list.close()
    panel.settings.close()
  }
})

test('registration needs a configured platform, an enabled application and no earlier registration', async () => {
  const cases = [
    [{}, undefined, true],
    [{ disabled: true }, undefined, false],
    [{}, { configured: false }, false],
    [{}, null, false],
  ]
  for (const [changes, provider, allowed] of cases) {
    const panel = miniProgram({ application: { ...application, ...changes } })
    if (provider === null) panel.server.provider = undefined
    else Object.assign(panel.server.provider, provider)
    const child = delegations(panel)
    assert.equal(child.state.canCreate.value, allowed, JSON.stringify([changes, provider]))
    child.props.connections = [delegation()]
    assert.equal(child.state.canCreate.value, false)
    child.list.close()
    panel.settings.close()
  }
})

test('an authorisation link is shown for a verified address and withdrawn once it is spent', async () => {
  const expires = new Date(Date.now() + 600_000).toISOString()
  const address = 'https://openauth.alipay.com/oauth2/appToAppAuth.htm?app_id=component'
  let answer = {
    authorization_url: 'https://elsewhere.example.test/authorise',
    expires_at: expires,
  }
  const panel = miniProgram({
    rows: [delegation()],
    handlers: {
      /** 执行脚本化的授权地址 */
      postAdminMiniProgramsByIdAuthorize: () => answer,
    },
  })
  const child = delegations(panel)
  try {
    await child.reload()
    const connection = child.props.connections[0]

    assert.equal(child.state.usable(connection), true)
    await child.state.authorise(connection)
    assert.equal(child.state.link.value, null)
    assert.equal(child.state.error.value, '平台授权链接无效，请重新生成。')

    // 经过验证的地址会显示其连接的名称，并且可以复制
    answer = { authorization_url: address, expires_at: expires }
    await child.state.authorise(connection)
    assert.deepEqual(child.state.link.value, {
      id: 'connection',
      name: 'Client',
      url: address,
      expires,
    })
    await child.state.copyLink()
    assert.deepEqual(panel.copied, [address])

    // 当平台报告授权后，链接将消失
    panel.server.rows = [delegation({ status: 'authorized', authorized_at: '2026-11-18' })]
    await child.reload()
    await settle()
    assert.equal(child.state.link.value, null)

    // 无法授权或激活另一个平台组件的连接
    assert.equal(child.state.usable(delegation({ component_app_id: 'replaced' })), false)
  } finally {
    child.list.close()
    panel.settings.close()
  }
})

test('paging leaves the chosen direct connection and credential draft intact', async () => {
  const delegated = Array.from({ length: 25 }, (_, index) =>
    delegation({ id: `delegation-${index}` }),
  )
  const panel = miniProgram({ rows: [direct, ...delegated] })
  try {
    const state = panel.state
    await state.load()
    assert.equal(state.inventory.data.value.providers.length, 2)
    state.credentials.value.app_secret = 'synthetic-draft'
    await state.turn(1)
    assert.equal(state.page.value, 2)
    assert.equal(state.items.value[0].id, delegated[24].id)
    assert.equal(state.connection.value.id, direct.id)
    assert.equal(state.credentials.value.app_secret, 'synthetic-draft')
  } finally {
    panel.settings.close()
  }
})

test('removing the last connection of a page reloads the preceding available page', async () => {
  const rows = Array.from({ length: 26 }, (_, index) => delegation({ id: `delegation-${index}` }))
  const panel = miniProgram({ rows })
  try {
    const state = panel.state
    await state.load()
    await state.turn(1)
    assert.equal(state.page.value, 2)
    rows.pop()
    await state.changed()
    assert.deepEqual(
      panel.workspace.calls.slice(-2).map((call) => call.query.page),
      [2, 1],
    )
    assert.equal(state.page.value, 1)
    assert.equal(state.items.value.length, 25)
  } finally {
    panel.settings.close()
  }
})

test('connections are read again on window focus only while a delegation can change elsewhere', async () => {
  const panel = miniProgram({ rows: [direct] })
  /** 统计连接的读取次数 */
  const reads = () =>
    operations(panel.workspace).filter((name) => name === 'getAdminClientsByIdMiniPrograms').length
  try {
    await panel.state.load()
    panel.state.refreshOnFocus()
    await settle()
    assert.equal(reads(), 1)

    panel.server.rows = [delegation()]
    await panel.state.load()
    panel.state.refreshOnFocus()
    await settle()
    assert.equal(reads(), 3)
  } finally {
    panel.settings.close()
  }
})
