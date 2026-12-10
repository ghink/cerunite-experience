import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as vue from 'vue'
import { loadSource, mountSetup } from './interaction-harness.mjs'
import { accountWorkspace, fixtureAccount, rejection, settle } from './account-fixtures.mjs'
import { deferred, linkStandIn, renderMarkup } from './shell-fixtures.mjs'

const pages = 'apps/account/app/pages/admin/'
const components = 'apps/account/app/components/'
const records = loadSource('apps/account/app/utils/auditRecords.ts')
const imports = { '~/utils/auditRecords': records }
const administrator = fixtureAccount({ uid: 'administrator', admin: true })
const catalogue = [
  {
    id: 'authentication',
    label: 'Sign-in and verification',
    events: [
      { event: 'auth.login', label: 'Signed in', target: 'user', failure_only: false },
      { event: 'auth.rejected', label: 'Sign-in refused', target: 'user', failure_only: true },
    ],
  },
  {
    id: 'administration',
    label: 'Administration',
    events: [
      {
        event: 'admin.client_updated',
        label: 'Application updated',
        target: 'application',
        failure_only: false,
      },
      {
        event: 'admin.settings_updated',
        label: 'Instance settings updated',
        target: 'instance',
        failure_only: false,
      },
      {
        event: 'admin.invitation_sent',
        label: 'Registration invitation sent',
        target: 'invitation',
        failure_only: false,
      },
    ],
  },
]

/** 描述了一条存储的审计记录，具有给定的差异 */
function record(id, changes = {}) {
  return {
    id,
    event: 'auth.login',
    outcome: 'success',
    actor: 'person1',
    target: 'person1',
    client_id: '',
    ip: '192.0.2.1',
    request_id: 'request-1',
    user_agent: 'Fixture browser',
    created_at: '2026-11-18T00:00:00Z',
    details: {},
    ...changes,
  }
}

const stored = [record(1), record(2, { outcome: 'failure', event: 'auth.rejected', actor: '' })]

/** 构建了一个包含审计辅助工具、脚本化日志和录音文件下载的管理员工作区 */
function auditWorkspace(options = {}) {
  const saved = []

  const workspace = accountWorkspace({
    user: administrator,
    path: options.path || '/admin/audit',
    middleware: 'admin',
    query: options.query,
    handlers: {
      /** 为测试数据事件命名 */
      getAdminAuditEvents: () => ({ groups: catalogue }),
      /** 列出存储的记录，共 120 条，满足请求要求 */
      getAdminAudit: ({ query }) => ({
        items: stored,
        total: 120,
        page: query.page,
        page_size: 50,
      }),
      /** 返回测试数据表格 */
      getAdminAuditExport: () => 'spreadsheet',
      ...options.handlers,
    },
  })

  Object.assign(workspace.globals, records, {
    /** 立即评估翻译后的值 */
    useTranslated: (factory) => factory(),
    /** 记录页面保存的每个文件 */
    saveFile: (content, name) => saved.push({ content, name }),
    /** 显示记录的时间戳 */
    displayDate: (value) => value,
  })
  for (const name of ['useAuditText', 'useAuditEvents']) {
    const path = `apps/account/app/composables/${name}.ts`
    Object.assign(workspace.globals, loadSource(path, workspace.globals, undefined, false, imports))
  }

  const account = workspace.globals.useCeruniteAPI('account')
  const publicConfiguration = loadSource('layers/ui/app/composables/usePublicConfig.ts', {
    ...workspace.globals,
    /** 提供公共配置操作，无需再次进行传输层验证 */
    useCeruniteAPI: () => ({
      /** 从响应脚本中请求配置信息 */
      publicConfiguration: () => account.call('getPublicConfig'),
    }),
    /** 为公共配置提供品牌标识 */
    useBranding: () => ({
      /** 保留测试数据品牌标识 */
      apply() {},
    }),
  })
  Object.assign(workspace.globals, publicConfiguration)

  /** 在工作区中设置页面或组件 */
  function mount(path, props = {}) {
    return mountSetup(path, workspace.globals, props, imports)
  }
  /** 渲染一个包含真实审计方和替代链接的组件 */
  function render(path, props = {}) {
    const party = loadSource(
      `${components}AuditParty.vue`,
      workspace.globals,
      undefined,
      true,
      imports,
    )
    const children = { AuditParty: party.default, NuxtLink: linkStandIn() }
    return renderMarkup(path, workspace.globals, props, children, imports)
  }
  return { workspace, saved, mount, render }
}

/** 按顺序列出一个操作的读取查询 */
function queries(workspace, operation) {
  return workspace.calls.filter((call) => call.operation === operation).map((call) => call.query)
}

test('the log reads what its address names and leaves unset filters out of the request', async () => {
  const from = '2026-11-17T00:00:00.000Z'
  const query = { event: 'auth.login', user: 'person1', outcome: 'failure', from, page: '2' }
  const { workspace, mount } = auditWorkspace({ query })
  const page = mount(`${pages}audit.vue`)
  try {
    const { state } = page
    await state.log.start()
    assert.deepEqual(queries(workspace, 'getAdminAudit'), [
      { page: 2, event: 'auth.login', user: 'person1', outcome: 'failure', from },
    ])
    assert.equal(state.page.value, 2)
    assert.equal(state.total.value, 120)
    assert.equal(state.filters.outcome, 'failure')
    assert.deepEqual(workspace.navigation, [])

    // 新的搜索从第一页开始，并写入到指定地址
    state.filters.outcome = ''
    state.filters.client_id = 'client-1'
    await state.log.search()
    assert.deepEqual(queries(workspace, 'getAdminAudit')[1], {
      page: 1,
      event: 'auth.login',
      user: 'person1',
      client_id: 'client-1',
      from,
    })
    assert.equal(workspace.route.query.client_id, 'client-1')
    assert.equal(workspace.route.query.outcome, undefined)
    assert.equal(workspace.route.query.page, undefined)
  } finally {
    page.close()
  }
})

test('a log that could not be read is a failure that can be repeated, not an empty log', async () => {
  let failing = true
  const { workspace, mount } = auditWorkspace({
    handlers: {
      /** 在测试数据恢复服务之前一直失败 */
      getAdminAudit: ({ query }) => {
        if (failing) throw rejection(503, { publicMessage: 'Unavailable' })
        return { items: stored, total: 2, page: query.page, page_size: 50 }
      },
    },
  })
  const page = mount(`${pages}audit.vue`)
  try {
    const { state } = page
    await state.log.start()
    assert.equal(state.log.error.value, 'Unavailable')
    assert.equal(state.log.loaded.value, false)
    assert.deepEqual(state.items.value, [])
    assert.equal(state.error.value, '')

    failing = false
    await state.log.retry()
    assert.equal(state.log.loaded.value, true)
    assert.equal(state.items.value.length, 2)
    assert.equal(queries(workspace, 'getAdminAudit').length, 2)
  } finally {
    page.close()
  }
})

test('the export uses the filters on screen, not edited or rejected ones', async () => {
  let failing = false
  const { workspace, saved, mount } = auditWorkspace({
    query: { user: 'person1' },
    handlers: {
      /** 在测试数据中断服务之前，持续提供日志服务 */
      getAdminAudit: ({ query }) => {
        if (failing) throw rejection(503, { publicMessage: 'Unavailable' })
        return { items: stored, total: 120, page: query.page, page_size: 50 }
      },
    },
  })
  const page = mount(`${pages}audit.vue`)
  try {
    const { state } = page
    await state.log.start()

    // 从未应用的编辑过的过滤器不会被导出
    state.filters.event = 'auth.rejected'
    await state.download()
    assert.deepEqual(queries(workspace, 'getAdminAuditExport'), [{ user: 'person1' }])
    assert.deepEqual(saved, [{ content: 'spreadsheet', name: 'audit.csv' }])

    // 失败的搜索会保留显示的过滤器、显示的页面以及导出结果不变
    failing = true
    await state.log.search()
    await state.log.turn(1)
    assert.equal(state.page.value, 1)
    assert.equal(state.log.filters.value.event, '')
    await state.download()
    assert.deepEqual(queries(workspace, 'getAdminAuditExport')[1], { user: 'person1' })
    assert.equal(workspace.route.query.event, undefined)
  } finally {
    page.close()
  }
})

test('a quick range and a row narrow the log from its first page and keep the other filters', async () => {
  const { workspace, mount } = auditWorkspace({ query: { outcome: 'failure', page: '3' } })
  const page = mount(`${pages}audit.vue`)
  try {
    const { state } = page
    await state.log.start()
    state.filters.to = '2026-11-01T00:00:00.000Z'
    const before = Date.now()
    await state.since(24)
    const read = queries(workspace, 'getAdminAudit')[1]
    const start = Date.parse(read.from)
    assert.ok(start >= before - 24 * 3_600_000 && start <= Date.now() - 24 * 3_600_000)
    assert.deepEqual({ ...read, from: '' }, { page: 1, outcome: 'failure', from: '' })
    assert.deepEqual(
      state.ranges.value.map((range) => range.hours),
      [1, 24, 168],
    )

    await state.only('person2')
    assert.equal(queries(workspace, 'getAdminAudit')[2].user, 'person2')
    assert.equal(queries(workspace, 'getAdminAudit')[2].page, 1)
    assert.equal(workspace.route.query.user, 'person2')
  } finally {
    page.close()
  }
})

test('time filters are instants in the address and local time in the form', async () => {
  const { mount } = auditWorkspace({ query: { from: '2026-11-17T08:30:00.000Z' } })
  const page = mount(`${pages}audit.vue`)
  try {
    const { state } = page
    await state.log.start()
    const local = records.localDateTime('2026-11-17T08:30:00.000Z')
    assert.match(local, /^2026-11-1[78]T\d\d:\d\d$/)
    assert.equal(state.from.value, local)
    assert.equal(new Date(local).toISOString(), '2026-11-17T08:30:00.000Z')

    state.to.value = '2026-11-18T09:15'
    assert.equal(state.filters.to, new Date('2026-11-18T09:15').toISOString())
    state.to.value = ''
    assert.equal(state.filters.to, '')
    assert.equal(records.instantFromLocal('not a time'), '')
    assert.equal(records.localDateTime('not a time'), '')
  } finally {
    page.close()
  }
})

test('events are chosen by name, and a log without the catalogue still filters by identifier', async () => {
  let failing = true
  const { workspace, mount } = auditWorkspace({
    query: { event: 'retired.event' },
    handlers: {
      /** 在测试数据恢复之前，会一直失败 */
      getAdminAuditEvents: () => {
        if (failing) throw rejection(503, { publicMessage: 'Unavailable' })
        return { groups: catalogue }
      },
    },
  })
  const page = mount(`${pages}audit.vue`)
  try {
    const { state } = page
    await Promise.all([state.events.load(), state.log.start()])
    assert.equal(state.events.loaded.value, false)
    assert.equal(state.events.error.value, 'Unavailable')
    assert.equal(state.log.loaded.value, true)
    assert.equal(state.events.label('auth.login'), 'auth.login')
    assert.deepEqual(queries(workspace, 'getAdminAudit'), [{ page: 1, event: 'retired.event' }])

    // 恢复的目录名称包含事件，并且还提供了一个过滤功能，但该过滤功能并未列出
    failing = false
    await state.events.load()
    assert.equal(state.events.label('auth.login'), 'Signed in')
    assert.equal(state.events.label('retired.event'), 'retired.event')
    assert.equal(state.unlisted.value, 'retired.event')
    state.filters.event = 'auth.login'
    assert.equal(state.unlisted.value, '')
  } finally {
    page.close()
  }
})

test('rows name their event, mark refusals and link accounts and applications', async () => {
  const { render } = auditWorkspace()
  const items = [
    record(1, { client_id: 'client 1' }),
    record(2, { outcome: 'failure', event: 'auth.rejected', actor: '', target: 'person2' }),
    record(3, { event: 'admin.client_updated', actor: 'machine:credential-1', target: 'client-2' }),
    record(4, { event: 'admin.settings_updated', actor: 'person3', target: 'instance' }),
    record(5, { event: 'unknown.event', actor: 'platform:wechat', target: 'opaque' }),
    record(6, { event: 'admin.invitation_sent', target: 'email:invited@example.test' }),
  ]
  const markup = await render(`${components}AuditTable.vue`, { items, catalogue, filterable: true })
  const rows = markup.split('<tr').slice(2)
  assert.equal(rows.length, 6)

  // 命名事件将其标识符作为次要文本，并将账号与应用程序关联起来
  assert.match(rows[0], /Signed in/)
  assert.match(rows[0], />auth\.login</)
  assert.match(rows[0], /href="\/admin\/users\/person1"/)
  assert.match(rows[0], /href="\/admin\/clients\/client%201"/)
  assert.doesNotMatch(rows[0], /bg-error-soft|pill-danger/)
  assert.equal(rows[0].split('只看此用户').length, 2)

  // 出现了拒绝情况，一个匿名操作者被提及，其操作的对象仍然是一个账号
  assert.match(rows[1], /bg-error-soft/)
  assert.match(rows[1], /pill-danger/)
  assert.match(rows[1], /失败 \/ 拦截/)
  assert.match(rows[1], /匿名 \/ 系统/)
  assert.match(rows[1], /href="\/admin\/users\/person2"/)

  // 其他主体和对象根据其类型命名，不会作为账号进行关联
  assert.match(rows[2], /href="\/admin\/credentials"[^>]*>机器管理凭证 credential-1</)
  assert.match(rows[2], /href="\/admin\/clients\/client-2"/)
  assert.doesNotMatch(rows[2], /只看此用户/)
  assert.match(rows[3], /本实例/)
  assert.doesNotMatch(rows[3], /href="\/admin\/users\/instance"/)
  assert.match(rows[4], /微信平台/)
  assert.match(rows[4], />unknown\.event</)
  assert.doesNotMatch(rows[4], /href="\/admin\/users\/opaque"/)
  assert.match(rows[5], />invited@example\.test</)

  // 属于一个账号列表无法提供更具体的筛选条件
  const plain = await render(`${components}AuditTable.vue`, { items, catalogue })
  assert.doesNotMatch(plain, /只看此用户/)
})

test('a row hands over its record and names each account once', async () => {
  const { workspace, mount } = auditWorkspace()
  const inspected = []
  const narrowed = []

  const table = mountSetup(
    `${components}AuditTable.vue`,
    workspace.globals,
    { items: [], catalogue },
    imports,
    {
      /** 记录一行请求显示的记录 */
      inspect: (shown) => inspected.push(shown),
      /** 记录账号，用于筛选列表中的条目 */
      filter: (uid) => narrowed.push(uid),
    },
  )

  try {
    const { state } = table
    assert.deepEqual(state.accounts(record(1)), ['person1'])
    assert.deepEqual(state.accounts(record(2, { actor: 'person1', target: 'person2' })), [
      'person1',
      'person2',
    ])
    const application = record(3, { event: 'admin.client_updated', target: 'client-1' })
    assert.deepEqual(state.accounts(application), ['person1'])
    assert.deepEqual(state.accounts(record(4, { actor: 'machine:credential-1', target: '' })), [])
    assert.equal(state.eventName(record(5, { event: 'unknown.event' })), 'unknown.event')

    state.emit('inspect', application)
    state.emit('filter', 'person2')
    assert.deepEqual(inspected, [application])
    assert.deepEqual(narrowed, ['person2'])
  } finally {
    table.close()
  }

  // 详情页直接显示列表已有的记录，避免再次读取
  const details = mount(`${components}AuditRecordDetails.vue`, { catalogue })
  try {
    let opened = 0
    details.state.modal.value = {
      /** 每次打开详细信息时都会进行计数 */
      showModal: () => opened++,
    }
    const before = { display_name: 'Old', disabled: false, admin: false, email_set: true }
    const after = { display_name: 'New', disabled: true, admin: false, email_set: true }
    const shown = record(7, {
      event: 'admin.client_updated',
      details: { before, after, credential_id: 'credential-1', changed_fields: ['name', 'scopes'] },
    })

    details.state.open(shown)
    assert.equal(opened, 1)
    assert.equal(details.state.definition.value.label, 'Application updated')
    assert.deepEqual(details.state.changes.value, [
      { field: 'disabled', before: false, after: true },
      { field: 'display_name', before: 'Old', after: 'New' },
    ])
    assert.deepEqual(details.state.context.value, [
      ['changed_fields', ['name', 'scopes']],
      ['credential_id', 'credential-1'],
    ])
    assert.deepEqual(workspace.calls, [])

    // 记录的值以文本形式保存，方便管理员阅读
    const { text } = details.state
    assert.equal(text.fieldName('disabled'), '已停用')
    assert.equal(text.fieldName('unlisted_field'), 'unlisted_field')
    assert.equal(text.contextName('credential_id'), '凭证 ID')
    assert.deepEqual(
      [true, false, null, '', ['a', 'b'], [], 7, { a: 1 }].map((value) => text.valueText(value)),
      ['是', '否', '—', '—', 'a, b', '—', '7', '{"a":1}'],
    )
  } finally {
    details.close()
  }
})

test('audit helpers read principals, snapshots and the filters that narrow a log', () => {
  assert.deepEqual(records.auditActor(''), { kind: 'none', id: '' })
  assert.deepEqual(records.auditActor('person1'), { kind: 'user', id: 'person1' })
  assert.deepEqual(records.auditActor('machine:c1'), { kind: 'credential', id: 'c1' })
  assert.deepEqual(records.auditActor('platform:alipay'), { kind: 'platform', id: 'alipay' })
  assert.deepEqual(records.auditChanges({ before: { a: 1 }, after: 'text' }), [])
  assert.deepEqual(records.auditChanges({ before: { a: 1 }, after: { a: 1, b: [1] } }), [
    { field: 'b', before: undefined, after: [1] },
  ])
  assert.deepEqual(records.auditContext({ before: {}, after: {}, z: 1, a: 2 }), [
    ['a', 2],
    ['z', 1],
  ])
  assert.deepEqual(records.auditSelection({ ...records.unfilteredAudit(), user: 'person1' }), {
    user: 'person1',
  })
  assert.equal(records.auditEventIndex(catalogue).get('auth.rejected').failure_only, true)
  assert.equal(records.auditEventIndex(catalogue).size, 5)
})

test('the audit list of one account shows a page only once it has arrived and drops a stale answer', async () => {
  const reads = []
  const { workspace, mount } = auditWorkspace({
    path: '/admin/users/target',
    handlers: {
      /** 在测试释放之前，保留每次审计读取的数据 */
      getAdminUsersByUidAudit: ({ query }) => {
        const read = deferred()
        reads.push({ ...read, page: query.page })
        return read.promise
      },
    },
  })
  const audit = mount(`${components}AdminUserAudit.vue`, { uid: 'target' })
  /** 描述了包含指定事件的 30 个事件中的一页 */
  const pageOf = (page, event) => ({ items: [{ id: page, event }], total: 30, page, page_size: 25 })

  try {
    const { events, names } = audit.state
    await names.load()
    assert.equal(names.label('auth.login'), 'Signed in')
    const first = events.start()
    await settle()
    const second = events.turn(1)
    await settle()
    assert.equal(audit.state.page.value, 1)
    assert.deepEqual(
      reads.map((read) => read.page),
      [1, 2],
    )

    reads[1].resolve(pageOf(2, 'auth.login'))
    await second
    reads[0].resolve(pageOf(1, 'stale'))
    await first
    assert.equal(audit.state.page.value, 2)
    assert.equal(audit.state.items.value[0].event, 'auth.login')
    assert.equal(audit.state.total.value, 30)
    assert.equal(events.hasNext.value, false)
    const read = workspace.calls.filter((call) => call.operation === 'getAdminUsersByUidAudit')[1]
    assert.deepEqual(read.params, { uid: 'target' })

    // 如果读取失败，则保持屏幕上的页面，并重复显示同一页面
    const third = events.turn(-1)
    await settle()
    reads[2].reject(rejection(503, { publicMessage: 'Unavailable' }))
    await third
    assert.equal(audit.state.page.value, 2)
    assert.equal(events.error.value, 'Unavailable')
    const repeated = events.retry()
    await settle()
    assert.equal(reads[3].page, 1)
    reads[3].resolve(pageOf(1, 'auth.register'))
    await repeated
    assert.equal(audit.state.page.value, 1)
  } finally {
    audit.close()
  }
})

const statistics = {
  users: 10,
  clients: 2,
  sessions: 3,
  overview: {
    date: '2026-11-18',
    min_date: '2026-10-01',
    max_date: '2026-11-18',
    new_day: { count: 1, delta: 1 },
    new_week: { count: 4, delta: -2 },
    dau: { count: 5, delta: 0 },
    wau: { count: 6, delta: 1 },
    mau: { count: 7, delta: 1 },
    curve: [
      { date: '2026-11-17', count: 3 },
      { date: '2026-11-18', count: 5 },
    ],
  },
}

/** 描述一天内的统计数据 */
function statisticsOf(date) {
  return { ...statistics, overview: { ...statistics.overview, date: date || '2026-11-18' } }
}

test('an expired statistics bookmark offers today and clears the rejected date on success', async () => {
  const date = '2020-01-01'
  const { workspace, mount } = auditWorkspace({
    path: '/admin',
    query: { date },
    handlers: {
      /** 提供今日服务，拒绝报告期外的日期 */
      getAdminStats: ({ query }) => {
        if (query.date) throw rejection(400, { errorCode: 'request_invalid' })
        return statisticsOf('')
      },
    },
  })
  const panel = mount(`${components}AdminUsageStatistics.vue`)

  try {
    await panel.state.reload()
    assert.equal(panel.state.dateRejected.value, true)
    await panel.state.recover()
    assert.deepEqual(queries(workspace, 'getAdminStats'), [{ date }, {}])
    assert.equal(panel.state.dateRejected.value, false)
    assert.equal(workspace.route.query.date, undefined)
  } finally {
    panel.close()
  }
})

test('statistics recover to today after navigation from the default reporting date', async () => {
  const { workspace, mount } = auditWorkspace({
    path: '/admin',
    handlers: {
      /** 返回当前日期，并拒绝浏览器历史记录中过期的日期 */
      getAdminStats: ({ query }) => {
        if (query.date) throw rejection(400, { errorCode: 'request_invalid' })
        return statisticsOf('')
      },
    },
  })

  const panel = mount(`${components}AdminUsageStatistics.vue`)
  const stop = vue.watchEffect(
    () => {
      void panel.state.dateRejected.value
    },
    { flush: 'sync' },
  )
  try {
    await panel.state.reload()
    workspace.route.query = { date: '2020-01-01' }
    await settle()
    assert.equal(panel.state.dateRejected.value, true)

    await panel.state.recover()
    assert.deepEqual(queries(workspace, 'getAdminStats'), [{}, { date: '2020-01-01' }, {}])
    assert.equal(workspace.route.query.date, undefined)
  } finally {
    stop()
    panel.close()
  }
})

test('the overview shows a statistics day only once it has been read and keeps it in the address', async () => {
  let failing = false
  const { workspace, mount } = auditWorkspace({
    path: '/admin',
    query: { date: '2026-11-10' },
    handlers: {
      /** 提供所请求日期的统计数据，直到测试数据中断服务为止 */
      getAdminStats: ({ query }) => {
        if (failing) throw rejection(503, { publicMessage: 'Unavailable' })
        return statisticsOf(query.date)
      },
    },
  })
  const panel = mount(`${components}AdminUsageStatistics.vue`)

  try {
    const { state } = panel
    assert.equal(state.chosen.value, '2026-11-10')
    await state.show(state.chosen.value)
    assert.deepEqual(queries(workspace, 'getAdminStats'), [{ date: '2026-11-10' }])
    assert.equal(state.overview.value.date, '2026-11-10')
    assert.equal(state.growth.value[0].label, '当日新增')
    assert.deepEqual(workspace.navigation, [])

    // 如果读取失败，可以选择该日期进行重试
    failing = true
    state.chosen.value = '2026-11-12'
    await state.show('2026-11-12')
    assert.equal(state.statistics.error.value, 'Unavailable')
    assert.equal(state.chosen.value, '2026-11-12')
    assert.equal(state.overview.value.date, '2026-11-10')
    assert.equal(workspace.route.query.date, '2026-11-10')

    // Retry 读取选定的日期，随后根据地址进行成功的外部导航
    failing = false
    await state.reload()
    assert.deepEqual(queries(workspace, 'getAdminStats')[2], { date: '2026-11-12' })
    assert.equal(workspace.route.query.date, '2026-11-12')
    workspace.route.query = { date: '2026-11-11' }
    await settle()
    assert.equal(state.overview.value.date, '2026-11-11')
    assert.equal(state.chosen.value, '2026-11-11')
    await state.show('2026-11-18')
    assert.equal(state.chosen.value, '2026-11-18')
    assert.equal(workspace.route.query.date, undefined)
    assert.equal(state.growth.value[0].label, '今日新增')
    assert.equal(state.count(undefined), '—')
  } finally {
    panel.close()
  }
})

test('each overview section reads through a typed operation and reports its own failure', async () => {
  const many = Array.from({ length: 9 }, (_, index) => record(index + 1))
  const { workspace, mount } = auditWorkspace({
    path: '/admin',
    handlers: {
      /** 列出九项最新记录 */
      getAdminAudit: ({ query }) => ({ items: many, total: 9, page: query.page, page_size: 50 }),
      /** 读取配置失败 */
      getPublicConfig: () => {
        throw rejection(503, { publicMessage: 'Unavailable' })
      },
    },
  })
  const activity = mount(`${components}AdminRecentActivity.vue`)
  const services = mount(`${components}AdminServiceSummary.vue`)
  try {
    await Promise.all([activity.state.names.load(), activity.state.reload()])
    assert.equal(activity.state.records.value.length, 6)
    assert.equal(activity.state.names.label('auth.login'), 'Signed in')
    assert.equal(activity.state.events.value.get('auth.login').target, 'user')
    assert.deepEqual(queries(workspace, 'getAdminAudit'), [{ page: 1 }])

    await services.state.reload()
    assert.equal(services.state.configuration.error.value, 'Unavailable')
    assert.equal(services.state.configuration.loaded.value, false)
    assert.equal(activity.state.recent.error.value, '')
    const administrative = workspace.calls.filter((call) => call.operation === 'getPublicConfig')
    assert.equal(administrative.length, 1)

    // 服务恢复后显示已配置的项目
    workspace.handlers.getPublicConfig = () => ({ registration: true, email_enabled: false })
    await services.state.reload()
    assert.deepEqual(
      services.state.services.value.map((service) => !!service.enabled),
      [true, false, false],
    )
  } finally {
    activity.close()
    services.close()
  }
})

test('refreshing the overview reads every section again and ignores a second request meanwhile', async () => {
  const { mount } = auditWorkspace({ path: '/admin' })
  const page = mount(`${pages}index.vue`)
  try {
    const { state } = page
    const pending = deferred()
    const reloaded = []
    /** 构建一个在测试数据加载时记录并完成的章节 */
    const section = (name) => ({
      /** 记录一次章节的重新加载 */
      reload: () => {
        reloaded.push(name)
        return pending.promise
      },
    })
    state.statistics.value = section('statistics')
    state.activity.value = section('activity')
    state.services.value = null

    const first = state.refresh()
    await state.refresh()
    assert.equal(state.refreshing.value, true)
    assert.deepEqual(reloaded, ['statistics', 'activity'])
    pending.resolve()
    await first
    assert.equal(state.refreshing.value, false)
  } finally {
    page.close()
  }
})

test('a metric change states its direction and the trend chart spans its days', async () => {
  const { render, mount } = auditWorkspace()
  const rising = await render(`${components}UserMetricChange.vue`, {
    metric: { count: 9, delta: 1200 },
    comparison: 'Compared with yesterday',
  })
  assert.match(rising, /text-success/)
  assert.match(rising, /\+1,200 ↑/)
  assert.match(rising, /title="Compared with yesterday"/)
  const falling = await render(`${components}UserMetricChange.vue`, {
    metric: { count: 9, delta: -3 },
  })
  assert.match(falling, /text-error/)
  assert.match(falling, /-3 ↓/)
  const level = await render(`${components}UserMetricChange.vue`, {
    metric: { count: 9, delta: 0 },
  })
  assert.match(level, /0 −/)

  const props = vue.reactive({ curve: statistics.overview.curve })
  const chart = mount(`${components}LoginTrendChart.vue`, props)
  try {
    const { state } = chart
    assert.deepEqual(
      state.points.value.map((point) => point.x),
      [45, 945],
    )
    assert.equal(state.ceiling.value, 5)
    state.selected.value = 1
    assert.equal(state.highlighted.value.date, '2026-11-18')

    // 单日与空序列的抽取，无需除以零
    props.curve = [{ date: '2026-11-18', count: 0 }]
    await vue.nextTick()
    assert.equal(state.selected.value, null)
    assert.deepEqual(state.points.value[0], { date: '2026-11-18', count: 0, x: 45, y: 190 })
    props.curve = []
    await vue.nextTick()
    assert.equal(state.area.value, '')
  } finally {
    chart.close()
  }
})
