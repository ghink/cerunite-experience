import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as vue from 'vue'
import { mountSetup } from './interaction-harness.mjs'
import { useLocale } from './shell-fixtures.mjs'

/** 描述了一个记录了特定差异的工单 */
function recorded(changes = {}) {
  return {
    id: 'earlier',
    actor: 'administrator',
    client_id: 'first-app',
    reason: 'Support request',
    scopes: ['openid'],
    created_at: '2026-11-16T09:00:00Z',
    expires_at: '2026-11-16T09:10:00Z',
    consumed_at: null,
    revoked_at: null,
    session_expires_at: null,
    ...changes,
  }
}

/** 执行组件操作并记录其失败情况 */
function useFeedback() {
  const busy = vue.ref(false)
  const error = vue.ref('')
  const success = vue.ref('')
  /** 执行一个操作并保留失败信息 */
  async function run(action, message = '') {
    try {
      await action()
      success.value = message
    } catch (failure) {
      error.value = failure.message
    }
  }
  return { busy, error, success, run }
}

/** 返回脚本化结果，如果脚本执行失败，则与服务相同 */
function read(scripted) {
  if (scripted instanceof Error) throw scripted
  return scripted
}

/** 返回符合条件的应用程序的选定页面，可附带测试数据的可选名称搜索 */
function eligiblePage(scripted, query) {
  const term = query.q?.toLowerCase() || ''
  const items = read(scripted).filter(
    (app) =>
      app.disabled === query.disabled &&
      app.allow_impersonation === query.allow_impersonation &&
      [app.client_id, app.name].some((value) => value.toLowerCase().includes(term)),
  )
  const offset = (query.page - 1) * 25
  return {
    items: items.slice(offset, offset + 25),
    page_size: 25,
    page: query.page,
    total: items.length,
  }
}

/** 返回脚本化票据资源清单的选定页面 */
function ticketPage(scripted, page) {
  const tickets = read(scripted)
  const offset = (page - 1) * 25
  return { items: tickets.slice(offset, offset + 25), page, page_size: 25, total: tickets.length }
}

/** 针对脚本化的票据资源清单和应用列表进行模拟挂载 */
function impersonation(inventory, applications = []) {
  const calls = []
  const confirmations = []
  /** 从资源清单中执行一个操作 */
  async function call(operation, input) {
    calls.push({
      operation,
      params: input?.params,
      ...(input?.query ? { query: input.query } : {}),
    })
    if (operation === 'getAdminClients') return eligiblePage(applications, input.query)
    if (operation === 'getAdminUsersByUidImpersonations')
      return ticketPage(inventory, input.query.page)
    if (operation === 'postAdminUsersByUidImpersonations')
      return { subject_token: 'new-ticket', impersonation: recorded({ id: 'issued' }) }
    return {}
  }

  const component = mountSetup(
    'apps/account/app/components/AdminImpersonation.vue',
    {
      useFeedback,
      useLocale,
      /** 提供一个软件开发包，用于在内存中发出、列出和撤销票据 */
      useCeruniteAPI: () => ({ call }),

      /** 在每张任务变更之前捕获目标显示的内容 */
      useConfirmation: () => ({
        /** 记录并接受一个确认 */
        confirm: ({ message }) => {
          confirmations.push(message)
          return true
        },
      }),

      /** 使用基础文本为每个应用命名 */
      useContentText: () => ({
        /** 保留测试数据应用的基础名称 */
        text: (value) => value,
      }),
    },
    { uid: 'target', eligible: true },
  )

  component.state.clientID.value = 'first-app'
  return { component, calls, confirmations }
}

test('revoking an earlier record keeps a new ticket that has not been collected', async () => {
  const { component, calls, confirmations } = impersonation(
    [recorded()],
    [
      {
        client_id: 'first-app',
        name: 'First application',
        disabled: false,
        allow_impersonation: true,
      },
    ],
  )
  const state = component.state

  try {
    await state.catalogue.start()
    await state.create()
    assert.equal(state.rawTicket.value, 'new-ticket')

    await state.revoke(recorded())
    assert.match(confirmations.at(-1), /target.*First application/)
    assert.deepEqual(calls.at(-2), {
      operation: 'deleteAdminUsersByUidImpersonationsById',
      params: { uid: 'target', id: 'earlier' },
    })
    assert.equal(state.rawTicket.value, 'new-ticket')
    assert.equal(state.ticketTarget.value.id, 'issued')
    assert.equal(state.uncollected.value, true)
  } finally {
    component.close()
  }
})

test('revoking the displayed ticket withdraws its credential', async () => {
  const { component } = impersonation([])
  const state = component.state

  try {
    await state.create()
    await state.revoke(recorded({ id: 'issued' }))
    assert.equal(state.rawTicket.value, '')
    assert.equal(state.ticketTarget.value, null)
    assert.equal(state.success.value, '模拟访问已撤销。')
  } finally {
    component.close()
  }
})

test('ticket history returns to the last available page after retention removes an old ticket', async () => {
  const inventory = Array.from({ length: 26 }, (_, index) => recorded({ id: String(index) }))
  const { component, calls } = impersonation(inventory)
  const { history, ticketPage, tickets } = component.state

  try {
    await history.start()
    await history.turn(1)
    assert.equal(ticketPage.value, 2)
    inventory.pop()
    await history.refresh()
    assert.deepEqual(
      calls.slice(-2).map(({ query }) => query.page),
      [2, 1],
    )
    assert.equal(ticketPage.value, 1)
    assert.equal(tickets.value.length, 25)
  } finally {
    component.close()
  }
})

test('a recorded ticket is described by its expiry and session and only live records can be revoked', () => {
  const { component } = impersonation([])
  const state = component.state
  state.now.value = Date.parse('2026-11-16T09:05:00Z')
  const cases = [
    [recorded(), 'pending', true],
    [recorded({ expires_at: '2026-11-16T09:04:00Z' }), 'expired', false],
    [recorded({ revoked_at: '2026-11-16T09:01:00Z' }), 'revoked', false],

    [
      recorded({
        consumed_at: '2026-11-16T09:02:00Z',
        session_expires_at: '2026-11-16T09:07:00Z',
      }),
      'active',
      true,
    ],
    [
      recorded({
        consumed_at: '2026-11-16T09:02:00Z',
        session_expires_at: '2026-11-16T09:04:30Z',
      }),
      'ended',
      false,
    ],
    [recorded({ consumed_at: '2026-11-16T09:02:00Z' }), 'ended', false],
  ]

  try {
    for (const [ticket, expected, live] of cases) {
      assert.equal(state.ticketState(ticket), expected)
      assert.equal(state.revocable(ticket), live)
    }
    assert.equal(state.stateLabels.expired, '已过期')
    assert.equal(state.stateLabels.active, '访问中')
  } finally {
    component.close()
  }
})

test('a failed read of applications or records is reported and repeated, never shown as none', async () => {
  const usable = {
    client_id: 'first-app',
    name: 'First',
    disabled: false,
    allow_impersonation: true,
  }
  const listed = [usable, { ...usable, client_id: 'off', allow_impersonation: false }]
  const failure = new Error('Unavailable')
  const { component, calls } = impersonation(failure, failure)
  const state = component.state

  try {
    await Promise.all([state.catalogue.start(), state.history.start()])
    for (const resource of [state.catalogue, state.history]) {
      assert.equal(resource.error.value, 'Unavailable')
      assert.equal(resource.loaded.value, false)
    }
    assert.equal(state.error.value, '')

    // 重复读取是指再次向服务发起请求，并查看其返回的结果
    const restored = impersonation([recorded()], listed)
    await Promise.all([
      restored.component.state.catalogue.start(),
      restored.component.state.history.start(),
    ])
    assert.deepEqual(restored.component.state.applications.value, [usable])
    assert.deepEqual(restored.component.state.tickets.value, [recorded()])
    assert.equal(restored.component.state.history.loaded.value, true)
    assert.deepEqual(
      calls.map((call) => call.operation),
      ['getAdminClients', 'getAdminUsersByUidImpersonations'],
    )
    restored.component.close()
  } finally {
    component.close()
  }
})

test('the picker can search later pages without clearing a selected application or its draft', async () => {
  const first = { client_id: 'first-app', name: 'First' }
  const last = { client_id: 'last-app', name: 'Find this later application' }
  const rows = [
    first,
    ...Array.from({ length: 24 }, (_, n) => ({
      client_id: `additional-${n}`,
      name: `Additional ${n}`,
    })),
    last,
  ].map((app) => ({
    ...app,
    disabled: false,
    allow_impersonation: true,
    allowed_scopes: ['openid'],
  }))
  const { component, calls } = impersonation([], rows)
  const state = component.state

  try {
    await state.catalogue.start()
    await vue.nextTick()
    state.reason.value = 'Support case'
    assert.equal(state.catalogue.hasNext.value, true)
    assert.equal(state.selected.value.client_id, 'first-app')
    await state.catalogue.turn(1)
    assert.equal(state.selected.value.client_id, 'first-app')
    assert.equal(state.reason.value, 'Support case')
    assert.deepEqual(
      state.options.value.map(({ client_id }) => client_id),
      ['first-app', 'last-app'],
    )

    // 从第一页开始搜索，无需取消所选选项及其原因
    state.filters.q = '  later application '
    await state.searchApplications()
    assert.equal(state.page.value, 1)
    assert.deepEqual(calls.at(-1).query, {
      page: 1,
      q: 'later application',
      disabled: false,
      allow_impersonation: true,
    })
    assert.deepEqual(
      state.applications.value.map(({ client_id }) => client_id),
      ['last-app'],
    )
    assert.equal(state.selected.value.client_id, 'first-app')
  } finally {
    component.close()
  }
})

test('a ticket below the former inventory limit remains revocable without losing a new credential', async () => {
  const older = recorded({ id: 'older-revocable' })
  const rows = Array.from({ length: 51 }, (_, index) => recorded({ id: `newer-${index}` }))
  const { component, calls } = impersonation([...rows, older])
  const state = component.state
  state.now.value = Date.parse('2026-11-16T09:05:00Z')

  try {
    state.reason.value = 'Retain this draft'
    await state.create()
    assert.equal(state.ticketTotal.value, 52)
    await state.history.turn(1)
    await state.history.turn(1)
    assert.equal(state.ticketPage.value, 3)
    assert.deepEqual(state.tickets.value, [rows[50], older])
    assert.equal(state.history.hasNext.value, false)
    assert.equal(state.revocable(older), true)

    await state.revoke(older)
    assert.deepEqual(calls.at(-2), {
      operation: 'deleteAdminUsersByUidImpersonationsById',
      params: { uid: 'target', id: older.id },
    })
    assert.deepEqual(calls.at(-1).query, { page: 3 })
    assert.equal(state.reason.value, 'Retain this draft')
    assert.equal(state.rawTicket.value, 'new-ticket')
  } finally {
    component.close()
  }
})

test('the records of an account that is no longer shown are withdrawn before the next read arrives', async () => {
  const { component } = impersonation([recorded()])
  const state = component.state

  try {
    await state.history.start()
    assert.equal(state.tickets.value.length, 1)

    state.history.reset()
    assert.deepEqual(state.tickets.value, [])
    assert.equal(state.history.loaded.value, false)
  } finally {
    component.close()
  }
})
