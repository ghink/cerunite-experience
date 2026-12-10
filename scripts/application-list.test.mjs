import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loadSource, mountSetup } from './interaction-harness.mjs'
import { accountWorkspace, fixtureAccount, rejection, settle } from './account-fixtures.mjs'
import { deferred } from './shell-fixtures.mjs'

const source = 'apps/account/app/pages/admin/clients/index.vue'
const categories = 'layers/ui/app/composables/useApplicationTypes.ts'
const applications = [
  { client_id: 'site', name: 'Site', application_type: 'spa', redirect_uris: [] },
  { client_id: 'service', name: 'Service', application_type: 'traditional_web', redirect_uris: [] },
  {
    client_id: 'shop',
    name: 'Shop',
    name_i18n: { fr: 'Boutique' },
    application_type: 'spa',
    redirect_uris: [],
  },
]

/** 回应与有界应用读取器相同的类别、术语和页面筛选条件 */
function applicationPage(query, rows = applications) {
  const q = query.q?.toLowerCase() || ''
  const matches = rows.filter(
    (application) =>
      (!query.application_type || application.application_type === query.application_type) &&
      [application.client_id, application.name, ...Object.values(application.name_i18n || {})].some(
        (name) => name.toLowerCase().includes(q),
      ),
  )
  const size = query.page_size || 25
  const offset = (query.page - 1) * size
  return {
    items: matches.slice(offset, offset + size),
    total: matches.length,
    page: query.page,
    page_size: size,
  }
}

/** 将应用列表与脚本化的操作和一个地址查询进行关联 */
function applicationList(options = {}) {
  const workspace = accountWorkspace({
    user: fixtureAccount({ admin: true }),
    path: '/admin/clients',
    middleware: 'admin',
    query: options.query,
    handlers: {
      /** 列出已注册的应用 */
      getAdminClients: ({ query }) => applicationPage(query),
      ...options.handlers,
    },
  })

  const globals = {
    ...workspace.globals,
    ...loadSource(categories, workspace.globals),
    /** 提供不随用户语言偏好变化的文本 */
    useContentText: () => ({
      /** 返回原创内容，保持不变 */
      text: (value) => value,
    }),
  }
  const page = mountSetup(source, globals)
  return { workspace, page, state: page.state }
}

/** 列出静态应用目录中的请求过滤器 */
function queries(workspace) {
  return workspace.calls
    .filter((call) => call.operation === 'getAdminClients')
    .map(({ query }) => query)
}

test('applications that could not be read are a failure, not an invitation to register the first one', async () => {
  let failing = true
  const { page, state } = applicationList({
    handlers: {
      /** 在测试数据恢复服务之前一直失败 */
      getAdminClients: ({ query }) => {
        if (failing) throw rejection(503, { publicMessage: 'Unavailable' })
        return applicationPage(query)
      },
    },
  })

  try {
    await state.registry.start()
    assert.equal(state.registry.error.value, 'Unavailable')
    assert.equal(state.registry.loaded.value, false)
    assert.deepEqual(state.clients.value, [])

    failing = false
    await state.registry.retry()
    assert.equal(state.registry.loaded.value, true)
    assert.equal(state.clients.value.length, 3)
  } finally {
    page.close()
  }
})

test('the category of the list comes from the address, is kept there and marks the way back', async () => {
  const { workspace, page, state } = applicationList({ query: { tab: 'spa' } })
  try {
    await state.registry.start()
    assert.equal(state.category.value, 'spa')
    assert.deepEqual(
      state.clients.value.map((client) => client.client_id),
      ['site', 'shop'],
    )
    assert.equal(state.origin.address.value, '/admin/clients?tab=spa')

    // 另一类别取代了地址条目，每个应用都不需要它
    state.category.value = 'native'
    await settle()
    assert.deepEqual(state.clients.value, [])
    assert.equal(workspace.route.fullPath, '/admin/clients?tab=native')
    assert.equal(state.origin.address.value, '/admin/clients?tab=native')
    state.category.value = 'all'
    await settle()
    assert.equal(workspace.route.fullPath, '/admin/clients')
    assert.equal(state.clients.value.length, 3)
    assert.deepEqual(queries(workspace), [
      { page: 1, application_type: 'spa' },
      { page: 1, application_type: 'native' },
      { page: 1 },
    ])
  } finally {
    page.close()
  }
})

test('registered applications can be found by name or identifier within their category', async () => {
  const { workspace, page, state } = applicationList({ query: { tab: 'spa' } })
  try {
    await state.registry.start()
    state.filters.q = '  BOUTIQUE '
    await state.search()
    assert.deepEqual(
      state.clients.value.map((client) => client.client_id),
      ['shop'],
    )
    assert.deepEqual(queries(workspace).at(-1), { page: 1, q: 'BOUTIQUE', application_type: 'spa' })
    state.filters.q = 'unmatched'
    await state.search()
    assert.deepEqual(state.clients.value, [])
    state.category.value = 'dynamic'
    await settle()
    assert.equal(state.category.value, 'dynamic')
    assert.equal(queries(workspace).length, 3)
  } finally {
    page.close()
  }
})

test('the returned directory address restores paging and a pending result keeps later filter input', async () => {
  const pending = deferred()
  const { workspace, page, state } = applicationList({
    query: { tab: 'spa', q: 'site', page: '2', page_size: '50', sort: 'name_descending' },
    handlers: {
      /** 延迟提交的搜索，但不延迟地址的初始页面 */
      getAdminClients: ({ query }) =>
        query.q === 'shop' ? pending.promise : { ...applicationPage(query), total: 101 },
    },
  })

  try {
    await state.registry.start()
    assert.deepEqual(queries(workspace)[0], {
      page: 2,
      q: 'site',
      page_size: 50,
      sort: 'name_descending',
      application_type: 'spa',
    })
    assert.equal(
      state.origin.address.value,
      '/admin/clients?tab=spa&q=site&page=2&page_size=50&sort=name_descending',
    )

    state.filters.q = 'shop'
    const search = state.search()
    state.filters.q = 'new draft'
    pending.resolve({ items: [applications[2]], total: 51, page: 1, page_size: 50 })
    await search
    assert.equal(state.filters.q, 'new draft')
    assert.equal(state.registry.filters.value.q, 'shop')
    assert.equal(workspace.route.query.q, 'shop')
    assert.equal(workspace.route.query.page, undefined)
    assert.equal(state.registry.hasNext.value, true)
  } finally {
    page.close()
  }
})

const metadata = loadSource('layers/ui/app/utils/applicationMetadata.ts')

/** 描述一种动态注册方式，具有特定的差异 */
function registration(changes = {}) {
  return {
    id: 'registration',
    client_id: 'https://app.example.test/metadata.json',
    version: 4,
    blocked: false,
    invalid: false,
    metadata: {
      client_name: 'Example',
      scopes: ['openid'],
      redirect_uris: ['https://app.example.test/cb'],
    },
    ...changes,
  }
}

/** 根据请求页面，将动态注册与给定记录关联起来 */
function dynamicRegistrations(pages, options = {}) {
  const workspace = accountWorkspace({
    user: fixtureAccount({ admin: true }),
    path: '/admin/clients',
    middleware: 'admin',
    answers: options.answers,
    handlers: {
      /** 列出了请求页面的五十一个注册信息 */
      getAdminDynamicClients: ({ query }) => ({
        items: pages[query.page] || [],
        total: 51,
        page: query.page,
        page_size: 50,
      }),
      ...options.handlers,
    },
  })
  const globals = { ...workspace.globals, ...metadata }
  const list = mountSetup('apps/account/app/components/DynamicApplications.vue', globals)
  return { workspace, list, state: list.state }
}

test('a registration shows what its metadata declares and ignores members of another shape', () => {
  assert.deepEqual(metadata.metadataPresentation(registration().metadata), {
    name: 'Example',
    scopes: ['openid'],
    redirects: ['https://app.example.test/cb'],
  })
  const malformed = {
    client_name: 7,
    scopes: 'openid profile',
    redirect_uris: [3, 'https://a.test'],
  }
  assert.deepEqual(metadata.metadataPresentation(malformed), {
    name: '',
    scopes: [],
    redirects: ['https://a.test'],
  })
})

test('blocking a registration sends its stored version and reads the shown page again', async () => {
  const { workspace, list, state } = dynamicRegistrations(
    { 1: [registration()] },
    { answers: [false] },
  )
  /** 列出迄今为止发送的注册更新信息 */
  const updates = () =>
    workspace.calls.filter((call) => call.operation === 'patchAdminDynamicClientsById')
  try {
    await state.registry.start()
    assert.equal(state.clients.value[0].name, 'Example')
    await state.blockClient(state.clients.value[0])
    assert.deepEqual(updates(), [])
    assert.equal(workspace.decisions[0].message.includes('Example'), true)

    await state.blockClient(state.clients.value[0])
    assert.deepEqual(updates()[0].params, { id: 'registration' })
    assert.deepEqual(updates()[0].body, { version: 4, blocked: true })
    assert.equal(workspace.calls.at(-1).operation, 'getAdminDynamicClients')
    assert.equal(state.success.value, '动态应用状态已更新。')
  } finally {
    list.close()
  }
})

test('removing the only registration of a page shows the page before it', async () => {
  const pages = {
    1: [registration({ id: 'kept' })],
    2: [registration({ id: 'expired', metadata: {} })],
  }

  const { workspace, list, state } = dynamicRegistrations(pages, {
    handlers: {
      /** 反映页面中已删除的注册信息以及总数 */
      getAdminDynamicClients: ({ query: { page } }) => ({
        items: pages[page],
        total: 50 + pages[2].length,
        page,
        page_size: 50,
      }),
      /** 移除最后的注册记录 */
      deleteAdminDynamicClientsById: () => {
        pages[2] = []
      },
    },
  })

  try {
    await state.registry.start()
    await state.registry.turn(1)
    assert.equal(state.page.value, 2)
    assert.equal(state.title(state.clients.value[0]), 'https://app.example.test/metadata.json')

    await state.deleteClient(state.clients.value[0])
    const removal = workspace.calls.find(
      (call) => call.operation === 'deleteAdminDynamicClientsById',
    )
    assert.deepEqual(removal.params, { id: 'expired' })
    assert.deepEqual(removal.body, { version: 4 })
    assert.equal(state.page.value, 1)
    assert.equal(state.clients.value[0].id, 'kept')
  } finally {
    list.close()
  }
})

test('registrations that could not be read show their failure and can be read again', async () => {
  let failing = true
  const { list, state } = dynamicRegistrations(
    { 1: [registration()] },
    {
      handlers: {
        /** 在测试数据恢复服务之前一直失败 */
        getAdminDynamicClients: () => {
          if (failing) throw rejection(503, { publicMessage: 'Unavailable' })
          return { items: [registration()], total: 1, page: 1, page_size: 50 }
        },
      },
    },
  )
  try {
    await state.registry.start()

    assert.equal(state.registry.error.value, 'Unavailable')
    assert.equal(state.registry.loaded.value, false)
    failing = false
    await state.registry.retry()
    assert.equal(state.clients.value.length, 1)
    assert.equal(state.registry.hasNext.value, false)
  } finally {
    list.close()
  }
})
