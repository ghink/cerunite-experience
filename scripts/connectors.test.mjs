// cspell:ignore dialog
import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as vue from 'vue'
import { loadSource, mountInstance, mountSetup } from './interaction-harness.mjs'
import { accountWorkspace, fixtureAccount, rejection } from './account-fixtures.mjs'

const catalogue = loadSource('apps/account/app/utils/connectorCatalogue.ts')
const imports = { '~/utils/connectorCatalogue': catalogue }
const components = 'apps/account/app/components/'
const events = ['*', 'account.deleted', 'auth.login', 'auth.register']
const mail = {
  kind: 'smtp',
  capability: 'email',
  label: 'SMTP',
  fields: [
    { key: 'host', type: 'text', required: true, destination: true },
    { key: 'port', type: 'number', required: true, destination: true, default: 587, minimum: 1 },
    { key: 'tls', type: 'select', required: true, options: ['starttls', 'implicit'] },
    { key: 'username', type: 'text', required: false },
    { key: 'password', type: 'secret', required: false, transmitted: true },
  ],
}
const webhook = {
  kind: 'webhook',
  capability: 'webhook',
  label: 'Event webhook',
  fields: [
    { key: 'endpoint', type: 'text', required: true },
    { key: 'events', type: 'events', required: true, options: events, default: ['auth.register'] },
    { key: 'signing_secret', type: 'secret', required: true },
  ],
}

/** 忽略测试数据默认操作 */
function ignoreDefault() {}

/** 描述了一个具有特定差异的存储邮件连接器 */
function storedMail(changes = {}) {
  return {
    id: 'connector',
    kind: 'smtp',
    capability: 'email',
    name: 'Mail',
    enabled: false,
    revision: 3,
    configuration: { host: 'mail.example.test', port: 587, tls: 'starttls' },
    configured_secrets: ['password'],
    ...changes,
  }
}

/** 使用连接器文本构建管理员工作区 */
function connectorWorkspace(handlers = {}, answers = []) {
  const workspace = accountWorkspace({
    user: fixtureAccount({ admin: true }),
    handlers,
    answers,
    path: '/admin/connectors',
    middleware: 'admin',
  })

  // 添加连接器组件需要读取的辅助工具
  const globals = {
    ...workspace.globals,
    /** 评估一次翻译后的值表 */
    useTranslated: (factory) => factory(),
  }
  Object.assign(
    globals,
    loadSource('apps/account/app/composables/useConnectorText.ts', globals, undefined, false),
  )

  /** 在此工作区中安装一个连接器组件的设置 */
  function mount(name, props = {}, emitted = {}) {
    return mountSetup(`${components}${name}.vue`, globals, props, imports, emitted)
  }
  /** 将一个连接器组件以其模型绑定作为真实实例进行安装 */
  function instance(name, props = {}, emitted = {}) {
    return mountInstance(`${components}${name}.vue`, globals, props, imports, emitted)
  }
  return { ...workspace, globals, mount, instance }
}

/** 安装连接器编辑器，使用原生模态替代和记录事件 */
function connectorEditor(workspace, drivers, platforms = false) {
  const reported = []
  const emitted = {
    /** 记录连接器已保存 */
    saved: () => reported.push('saved'),
    /** 记录对另一个提供方的请求 */
    reselect: () => reported.push('reselect'),
  }
  const editor = workspace.mount('ConnectorEditorDialogue', { drivers, platforms }, emitted)
  editor.state.modal.value = {
    /** 忽略打开测试数据模态窗口的请求 */
    showModal() {},
    /** 忽略关闭测试数据模态的请求 */
    close() {},
  }
  return { ...editor, reported }
}

test('the connector editor asks before discarding a credential and refuses to close while saving', async () => {
  const workspace = connectorWorkspace({}, [false, true])
  const editor = connectorEditor(workspace, [mail])
  try {
    editor.state.open(storedMail())
    editor.state.secrets.value.password = 'fixture-uncommitted'
    editor.state.busy.value = true
    assert.equal(await editor.state.discard(), false)
    assert.equal(workspace.decisions.length, 0)
    editor.state.busy.value = false

    assert.equal(await editor.state.discard(), false)
    assert.equal(editor.state.secrets.value.password, 'fixture-uncommitted')
    assert.equal(await editor.state.discard(), true)
    assert.deepEqual(editor.state.secrets.value, {})
    assert.equal(workspace.decisions.length, 2)
  } finally {
    editor.close()
  }
})

test('a new connector starts from the values its driver offers and submits numbers as numbers', () => {
  const values = catalogue.connectorValues(mail)
  assert.deepEqual(values, { host: '', port: 587, tls: 'starttls', username: '' })
  assert.equal('password' in values, false)

  const configuration = catalogue.connectorConfiguration(mail, {
    ...values,
    host: 'a',
    port: '465',
  })
  assert.deepEqual(configuration, { host: 'a', port: 465, tls: 'starttls' })
  assert.deepEqual(catalogue.connectorValues(webhook).events, ['auth.register'])
})

test('a stored connector is edited as an independent copy of its settings', () => {
  const stored = storedMail({ kind: 'webhook', configuration: { events: ['auth.login'] } })
  const values = catalogue.connectorValues(webhook, stored)
  values.events.push('auth.register')
  assert.deepEqual(stored.configuration.events, ['auth.login'])
})

test('a moved destination names the stored credentials that are sent to it', () => {
  const stored = storedMail()
  const unchanged = catalogue.connectorValues(mail, stored)
  assert.deepEqual(catalogue.credentialsToResubmit(mail, stored, unchanged), [])
  assert.deepEqual(
    catalogue.credentialsToResubmit(mail, stored, { ...unchanged, tls: 'implicit' }),
    [],
  )

  const moved = { ...unchanged, host: 'elsewhere.example.test' }
  assert.deepEqual(catalogue.credentialsToResubmit(mail, stored, moved), ['password'])
  assert.deepEqual(catalogue.credentialsToResubmit(mail, null, moved), [])
  const withoutSecret = storedMail({ configured_secrets: [] })
  assert.deepEqual(catalogue.credentialsToResubmit(mail, withoutSecret, moved), [])
})

test('capabilities are grouped into categories and events by their namespace', () => {
  assert.equal(catalogue.inConnectorCategory('sms', 'messaging'), true)
  assert.equal(catalogue.inConnectorCategory('sms', 'storage'), false)
  assert.equal(catalogue.inConnectorCategory('wechat', 'all'), true)
  assert.equal(catalogue.connectorAppearance('unknown').icon, 'grid')
  assert.deepEqual(catalogue.eventGroups(events.slice(1)), [
    { group: 'account', events: ['account.deleted'] },
    { group: 'auth', events: ['auth.login', 'auth.register'] },
  ])
})

for (const [platforms, group] of [
  [false, 'Connectors'],
  [true, 'Platforms'],
]) {
  test(`the editor saves through the ${group} operations and never resends a kept credential`, async () => {
    const workspace = connectorWorkspace()
    const editor = connectorEditor(workspace, [mail], platforms)

    try {
      editor.state.open(undefined, 'smtp')
      editor.state.name.value = 'Mail'
      editor.state.values.value.host = 'mail.example.test'
      editor.state.secrets.value.password = 'synthetic-secret'
      await editor.state.save()
      assert.equal(workspace.calls[0].operation, `postAdmin${group}`)
      assert.deepEqual(workspace.calls[0].body.secrets, { password: 'synthetic-secret' })
      assert.deepEqual(editor.state.secrets.value, {})

      editor.state.open(storedMail())
      assert.equal(editor.state.values.value.host, 'mail.example.test')
      editor.state.name.value = 'Renamed'
      await editor.state.save()
      assert.equal(workspace.calls[1].operation, `patchAdmin${group}ById`)
      assert.deepEqual(workspace.calls[1].params, { id: 'connector' })
      assert.deepEqual(workspace.calls[1].body, {
        kind: 'smtp',
        name: 'Renamed',
        enabled: false,
        revision: 3,
        configuration: { host: 'mail.example.test', port: 587, tls: 'starttls' },
        secrets: {},
      })
      assert.deepEqual(editor.reported, ['saved', 'saved'])
    } finally {
      editor.close()
    }
  })
}

test('the editor asks again for a credential whose destination moved and can remove an optional one', async () => {
  const workspace = connectorWorkspace()
  const editor = connectorEditor(workspace, [mail])

  try {
    editor.state.open(storedMail())
    assert.equal(editor.state.configured('password'), true)
    assert.deepEqual(editor.state.resubmit.value, [])

    editor.state.values.value.host = 'elsewhere.example.test'
    assert.deepEqual(editor.state.resubmit.value, ['password'])

    editor.state.values.value.host = 'mail.example.test'
    editor.state.cleared.value.password = true
    await editor.state.save()
    assert.deepEqual(workspace.calls[0].body.secrets, { password: '' })
  } finally {
    editor.close()
  }
})

test('unreadable stored credentials count as missing', () => {
  const workspace = connectorWorkspace()
  const editor = connectorEditor(workspace, [mail])

  try {
    editor.state.open(storedMail({ credentials_unavailable: true }))
    assert.equal(editor.state.configured('password'), false)
  } finally {
    editor.close()
  }
})

test('a webhook without any event is refused before a request and a rejected save stays open', async () => {
  const workspace = connectorWorkspace({
    /** 拒绝连接器 */
    postAdminConnectors: () => {
      throw rejection(400, { publicMessage: 'Rejected' })
    },
  })
  const editor = connectorEditor(workspace, [webhook])

  try {
    editor.state.open(undefined, 'webhook')
    editor.state.values.value.events = []
    await editor.state.save()
    assert.deepEqual(workspace.calls, [])
    assert.equal(editor.state.error.value, '请至少选择一个事件。')

    editor.state.values.value.events = ['*']
    editor.state.secrets.value.signing_secret = 'synthetic-signing-secret'
    await editor.state.save()
    assert.equal(editor.state.error.value, 'Rejected')
    assert.equal(editor.state.secrets.value.signing_secret, 'synthetic-signing-secret')
    assert.deepEqual(editor.reported, [])
  } finally {
    editor.close()
  }
})

test('the event selection switches between everything and named events and drops unsupported entries', async () => {
  const workspace = connectorWorkspace()
  const props = vue.reactive({
    label: 'Events',
    options: events,
    modelValue: ['auth.login', 'auth.removed'],
  })
  const input = workspace.instance('ConnectorEventsInput', props, {
    /** 像父对象一样应用已发布的选项 */
    'update:modelValue': (value) => (props.modelValue = value),
  })

  try {
    assert.deepEqual(input.state.unsupported.value, ['auth.removed'])
    input.state.drop('auth.removed')
    await vue.nextTick()
    input.state.toggle('auth.register', { target: { checked: true } })
    await vue.nextTick()
    assert.deepEqual(props.modelValue, ['auth.login', 'auth.register'])
    assert.equal(input.state.chosen(['auth.login', 'auth.register', 'account.deleted']), 2)

    input.state.subscribeAll({ target: { checked: true } })
    await vue.nextTick()
    assert.deepEqual(props.modelValue, ['*'])
    assert.equal(input.state.all.value, true)
    input.state.subscribeAll({ target: { checked: false } })
    await vue.nextTick()
    assert.deepEqual(props.modelValue, [])
  } finally {
    input.close()
  }
})

/** 读取选定的测试数据页面，并在应用类别之前统计每个连接器的数量 */
function connectorPage(items, query, drivers = []) {
  const page = query.page ?? 1
  const page_size = query.page_size ?? 25
  const capability_counts = {}
  for (const item of items)
    capability_counts[item.capability] = (capability_counts[item.capability] ?? 0) + 1
  const filtered = items.filter(
    (item) =>
      (!query.ids || query.ids.split(',').includes(item.id)) &&
      (!query.capability || item.capability === query.capability) &&
      (!query.category || (query.category === 'messaging' && item.capability === 'email')),
  )
  return {
    items: filtered.slice((page - 1) * page_size, page * page_size),
    drivers,
    capability_counts,
    page,
    page_size,
    total: filtered.length,
  }
}

test('the connector list removes with the stored revision after confirmation and tests by capability', async () => {
  const stored = [storedMail({ enabled: true }), storedMail({ id: 'hook', capability: 'webhook' })]
  const workspace = connectorWorkspace(
    {
      /** 列出存储的连接器 */
      getAdminConnectors: ({ query }) => connectorPage(stored, query, [mail, webhook]),
    },
    [false, true],
  )
  const list = workspace.mount('ServiceConnectors')
  /** 列出在初始读取之后调用的操作 */
  const operations = () => workspace.calls.slice(1).map((entry) => entry.operation)

  try {
    await list.state.load()
    assert.equal(list.state.counted.value.find((entry) => entry.id === 'messaging').count, 1)
    assert.equal(list.state.driverOf(stored[1]).kind, 'smtp')

    await list.state.remove(stored[1])
    assert.deepEqual(operations(), [])
    assert.equal(workspace.decisions[0].danger, true)

    await list.state.remove(stored[1])
    const removal = workspace.calls.find((entry) => entry.operation === 'deleteAdminConnectorsById')
    assert.deepEqual(removal.params, { id: 'hook' })
    assert.deepEqual(removal.body, { revision: 3 })

    // 逐一确认测试邮件、短信和事件后能直接看到该连接器的投递记录
    await list.state.test(stored[0])
    assert.equal(list.state.tab.value, 'deliveries')
    assert.equal(list.state.tested.value, stored[0].id)

    list.state.showSection('providers')
    await list.state.test({ ...stored[0], capability: 'sms', id: 'gateway' })
    assert.equal(list.state.tab.value, 'deliveries')
    assert.equal(list.state.tested.value, 'gateway')
    await list.state.test(stored[1])
    assert.deepEqual(operations().slice(-3), [
      'postAdminNotificationsTest',
      'postAdminNotificationsSmsTest',
      'postAdminConnectorsByIdTest',
    ])
    assert.equal(list.state.tab.value, 'deliveries')
    assert.equal(list.state.tested.value, 'hook')
    list.state.showSection('deliveries')
    assert.equal(list.state.tested.value, '')
  } finally {
    list.close()
  }
})

test('connectors that could not be read are a failure, and their sections are kept in the address', async () => {
  let failing = true
  const workspace = connectorWorkspace({
    /** 在测试数据恢复服务之前一直失败 */
    getAdminConnectors: ({ query }) => {
      if (failing) throw rejection(503, { publicMessage: 'Unavailable' })
      return connectorPage([storedMail()], query, [mail])
    },
  })
  const list = workspace.mount('ServiceConnectors')
  try {
    await list.state.load()
    assert.equal(list.state.catalogue.error.value, 'Unavailable')
    assert.equal(list.state.catalogue.loaded.value, false)
    assert.deepEqual(list.state.items.value, [])

    failing = false
    await list.state.load()
    assert.equal(list.state.catalogue.loaded.value, true)
    assert.equal(list.state.visibleItems.value.length, 1)

    // 该部分与类别各自保留着自己的地址条目
    list.state.category.value = 'storage'
    list.state.showSection('deliveries')
    await vue.nextTick()
    await vue.nextTick()
    assert.deepEqual(workspace.route.query, { category: 'storage', tab: 'deliveries' })
    assert.deepEqual(list.state.visibleItems.value, [])
  } finally {
    list.close()
  }
})

/** 将投递列表挂载起来，并读取测试数据以使其自我稳定 */
function deliveryList(props = {}) {
  const reads = []
  const connectors = [storedMail({ id: 'hook', capability: 'webhook', name: 'Order events' })]
  const workspace = connectorWorkspace({
    /** 读取 webhook 页面或解析其外部引用 */
    getAdminConnectors: ({ query }) => connectorPage(connectors, query),
    /** 记录一个读取的值，并留给测试来确认 */
    getAdminDeliveries: ({ query }) => {
      const read = pendingRead(query)
      reads.push(read)
      return read.promise
    },
  })
  const list = workspace.mount('ConnectorDeliveries', props)
  return { ...list, workspace, reads }
}

/** 创建一个未处理的投递读取操作，该操作会记住其作为传输的查询 */
function pendingRead(query) {
  let resolve
  const promise = new Promise((done) => (resolve = done))
  /** 根据提供的记录，该页面要求执行以下操作： */
  function answer(items) {
    resolve({ items, total: items.length, page: query.page, page_size: 50 })
  }
  return { query: JSON.parse(JSON.stringify(query)), promise, answer }
}

test('a changed delivery filter reads again and an older answer never replaces the newer one', async () => {
  const list = deliveryList()
  try {
    const state = list.state
    const initial = state.start()
    state.filters.state = 'failed'
    const filtered = state.deliveries.search()
    assert.deepEqual(
      list.reads.map((read) => read.query),
      [{ page: 1 }, { page: 1, state: 'failed' }],
    )

    list.reads[1].answer([{ id: 2, state: 'failed' }])
    await filtered
    list.reads[0].answer([{ id: 1, state: 'delivered' }])
    await initial
    assert.deepEqual(state.items.value, [{ id: 2, state: 'failed' }])
    assert.equal(state.deliveries.loading.value, false)
  } finally {
    list.close()
  }
})

test('the deliveries of a tested event connector are listed first and every delivery on request', async () => {
  const list = deliveryList({ endpoint: 'hook' })
  try {
    const state = list.state
    const first = state.start()
    assert.deepEqual(list.reads[0].query, { page: 1, endpoint_id: 'hook' })
    list.reads[0].answer([])
    await first
    assert.deepEqual(
      state.destinations.value.map((connector) => connector.id),
      ['hook'],
    )

    state.filters.endpoint_id = ''
    const every = state.deliveries.search()
    assert.deepEqual(list.reads[1].query, { page: 1 })
    list.reads[1].answer([])
    await every
  } finally {
    list.close()
  }
})

test('a delivery names its destination, its next attempt and its outcome without provider text', async () => {
  const list = deliveryList()
  try {
    const ready = list.state.start()
    list.reads[0].answer([
      { id: 1, endpoint_id: 'hook' },
      { id: 2, endpoint_id: 'removed' },
    ])
    await ready
    const { destinationName, stateLabels } = list.state
    const row = list.workspace.mount('DeliveryHistoryRow', { delivery: { state: 'failed' } })
    const { retrying, resultLabel, kindLabels } = row.state
    assert.equal(destinationName({ endpoint_id: 'hook' }), 'Order events')
    assert.equal(destinationName({ endpoint_id: 'removed' }), '已删除的连接器')
    assert.equal(destinationName({ endpoint_id: null }), '')

    assert.equal(retrying({ state: 'pending', attempts: 2 }), true)
    assert.equal(retrying({ state: 'pending', attempts: 0 }), false)
    assert.equal(retrying({ state: 'failed', attempts: 5 }), false)

    // 为每种已记录的类型和状态显示名称，未知结果使用统一名称
    for (const kind of ['webhook', 'email', 'sms', 'security', 'security_sms'])
      assert.ok(kindLabels[kind], kind)
    for (const state of ['pending', 'processing', 'delivered', 'failed', 'cancelled'])
      assert.ok(stateLabels[state], state)
    assert.notEqual(resultLabel('timeout'), resultLabel('dns'))
    assert.notEqual(resultLabel('address_blocked'), resultLabel('provider_rejected'))
    assert.notEqual(resultLabel('accepted'), resultLabel(''))
    assert.equal(resultLabel('private provider response'), resultLabel('unknown'))
    assert.ok(!resultLabel('private provider response').includes('private'))
    row.close()
  } finally {
    list.close()
  }
})

test('a failed delivery is queued again and the shown page is read again', async () => {
  const list = deliveryList()
  try {
    const state = list.state
    const first = state.start()
    list.reads[0].answer([{ id: 7, state: 'failed' }])
    await first
    const retrying = state.retry({ id: 7 })
    await vue.nextTick()
    await vue.nextTick()
    const queued = list.workspace.calls.find(
      (call) => call.operation === 'postAdminDeliveriesByIdRetry',
    )
    assert.deepEqual(queued.params, { id: '7' })
    list.reads[1].answer([{ id: 7, state: 'pending' }])
    await retrying
    assert.equal(state.success.value, '已重新排队。')
    assert.equal(state.items.value[0].state, 'pending')
  } finally {
    list.close()
  }
})

test('the provider catalogue filters by category and by text in the translated names', () => {
  const workspace = connectorWorkspace()
  const categories = [{ id: 'all', label: 'All' }]
  const chosen = []
  const picker = workspace.mount(
    'ConnectorPickerDialogue',
    { drivers: [mail, webhook], categories },
    {
      /** 记录选定的驱动程序 */
      select: (driver) => chosen.push(driver.kind),
    },
  )

  try {
    assert.equal(picker.state.matches.value.length, 2)
    picker.state.category.value = 'events'
    assert.deepEqual(
      picker.state.matches.value.map((driver) => driver.kind),
      ['webhook'],
    )

    picker.state.category.value = 'all'
    picker.state.search.value = '邮件'
    assert.deepEqual(
      picker.state.matches.value.map((driver) => driver.kind),
      ['smtp'],
    )
    picker.state.choose(mail)
    assert.deepEqual(chosen, ['smtp'])
  } finally {
    picker.close()
  }
})

test('category tabs move with the arrow, Home and End keys and wrap at both ends', async () => {
  const workspace = connectorWorkspace()
  const props = vue.reactive({
    label: 'Categories',
    categories: [{ id: 'all' }, { id: 'messaging' }, { id: 'storage' }],
    modelValue: 'all',
  })
  const tabs = workspace.instance('ConnectorCategoryTabs', props, {
    /** 应用已发布的类别作为父级 */
    'update:modelValue': (value) => (props.modelValue = value),
  })
  /** 向选定的标签页发送一个键，并让父进程应用结果 */
  async function press(key) {
    tabs.state.move({ key, preventDefault: ignoreDefault, currentTarget: {} })
    await vue.nextTick()
  }

  try {
    await press('ArrowLeft')
    assert.equal(props.modelValue, 'storage')
    await press('ArrowRight')
    assert.equal(props.modelValue, 'all')
    await press('End')
    assert.equal(props.modelValue, 'storage')
    await press('Home')
    assert.equal(props.modelValue, 'all')
    await press('Enter')
    assert.equal(props.modelValue, 'all')
  } finally {
    tabs.close()
  }
})
