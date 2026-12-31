import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loadSource, mountSetup } from './interaction-harness.mjs'
import { accountWorkspace, operations, rejection } from './account-fixtures.mjs'

const pages = 'apps/account/app/pages/'
const sessions = [
  { id: 'here', current: true, user_agent: 'Macintosh' },
  { id: 'elsewhere', current: false, user_agent: 'Android', ip: '192.0.2.21' },
]

test('a committed withdrawal stays visible while a later status read is unavailable', async () => {
  let withdrawn = false
  const workspace = accountWorkspace({
    handlers: {
      /** 在撤销操作之前，返回原始的请求数据 */
      getAccountDeletionRequest: () => {
        if (withdrawn) throw rejection(503)
        return { request: { id: 'request', status: 'pending' } }
      },
      /** 接受撤销操作 */
      postAccountDeletionRequestByIdWithdraw: () => {
        withdrawn = true
      },
    },
  })
  const page = workspace.mount('apps/account/app/components/SecurityAccountDeletion.vue')

  try {
    await page.state.loadDeletion()
    await page.state.withdrawDeletion()
    assert.equal(page.state.deletionRequest.value.status, 'withdrawn')
    assert.ok(page.state.success.value)
    await page.state.run(page.state.loadDeletion)
    await page.state.withdrawDeletion()
    assert.equal(page.state.deletionRequest.value.status, 'withdrawn')
    assert.equal(operations(workspace).filter((name) => name.includes('Withdraw')).length, 1)
  } finally {
    page.close()
  }
})

/** 返回一页的测试数据清单项 */
function pageOf(items, number = 1) {
  return {
    items: items.slice((number - 1) * 25, number * 25),
    total: items.length,
    page: number,
    page_size: 25,
  }
}

/** 挂载了记录了注销目的设备页面 */
function devicePage(options = {}) {
  const finished = []
  const workspace = accountWorkspace({
    path: '/devices',
    answers: options.answers,
    /** 记录每次注销的目的地 */
    finishLogout: (result) => finished.push(result.logout_url),
    handlers: {
      /** 列出账号的会话记录 */
      getAccountSessions: ({ query }) => pageOf(sessions, query.page),
      /** 结束会话 */
      deleteAccountSessionsById: ({ params }) => ({
        current_session_ended: params.id === 'here',
        logout_url: params.id === 'here' ? '/signed-out' : '',
      }),
      /** 每会话结束时 */
      postAccountLogoutAll: () => ({ logout_url: '/signed-out-everywhere' }),
      ...options.handlers,
    },
  })

  const location = 'layers/ui/app/composables/useSessionLocation.ts'
  const globals = {
    ...workspace.globals,
    ...loadSource(location, workspace.globals),
  }
  const page = mountSetup(`${pages}devices.vue`, globals)
  return { workspace, page, state: page.state, finished }
}

test('devices show a region only when a localised or English name is available', async () => {
  const rows = [{ ...sessions[0], location: null }]
  const { state, page } = devicePage({
    handlers: {
      /** 返回这一页的设备和当前可用的地区 */
      getAccountSessions: () => pageOf(rows),
    },
  })
  try {
    await state.load()
    assert.equal(state.locationName(null), '')
    assert.equal(state.hasRegion.value, false)
    rows.push({ ...sessions[1], location: { names: { 'zh-CN': ' 杭州 ', en: 'Hangzhou' } } })
    await state.devices.refresh()
    assert.equal(state.hasRegion.value, true)
    assert.equal(state.locationName(rows[1].location), '杭州')
    assert.equal(state.locationName({ names: { 'zh-CN': ' ', en: 'London' } }), 'London')
  } finally {
    page.close()
  }
})

test('signing out everywhere stays available when the devices could not be read', async () => {
  const { workspace, page, state, finished } = devicePage({
    handlers: {
      /** 总是失败 */
      getAccountSessions: () => {
        throw rejection(503, { publicMessage: 'Unavailable' })
      },
    },
  })
  try {
    await state.load()
    assert.equal(state.devices.error.value, 'Unavailable')
    assert.equal(state.devices.loaded.value, false)
    assert.deepEqual(state.sessions.value, [])
    assert.equal(state.busy.value, false)

    await state.revokeAll()
    assert.equal(workspace.decisions[0].danger, true)
    assert.equal(operations(workspace).includes('postAccountLogoutAll'), true)
    assert.deepEqual(finished, ['/signed-out-everywhere'])
  } finally {
    page.close()
  }
})

test('ending another device reads the list again and ending this one leaves the account', async () => {
  const { workspace, page, state, finished } = devicePage({ answers: [false] })
  try {
    await state.load()
    await state.revoke(sessions[1])
    assert.ok(workspace.decisions[0].message.includes('192.0.2.21'))
    assert.equal(operations(workspace).includes('deleteAccountSessionsById'), false)

    // 在续订之前处于当前状态的会话，现在属于其他设备行
    await state.revoke({ ...sessions[1], current: true })
    const ended = workspace.calls.find((call) => call.operation === 'deleteAccountSessionsById')
    assert.deepEqual(ended.params, { id: 'elsewhere' })
    assert.equal(operations(workspace).at(-1), 'getAccountSessions')
    assert.deepEqual(finished, [])
    assert.ok(workspace.globals.useAccount().user.value)
    assert.equal(state.success.value, '设备已退出登录。')

    await state.revoke(sessions[0])
    assert.equal(workspace.decisions.at(-1).message, '确认退出当前设备？其他设备不受影响。')
    assert.equal(operations(workspace).at(-1), 'deleteAccountSessionsById')
    assert.equal(workspace.globals.useAccount().user.value, null)
    assert.deepEqual(finished, ['/signed-out'])
  } finally {
    page.close()
  }
})

test('both local sign-out actions complete while session reads are unavailable', async () => {
  for (const action of ['current', 'all']) {
    const { workspace, page, state, finished } = devicePage({
      handlers: {
        /** 在该操作之后，拒绝任何会话读取 */
        getAuthSession: () => {
          throw rejection(503)
        },
      },
    })
    try {
      if (action === 'current') await state.revoke(sessions[0])
      else await state.revokeAll()
      assert.equal(finished.length, 1)
      assert.equal(workspace.globals.useAccount().user.value, null)
      assert.equal(operations(workspace).includes('getAuthSession'), false)
    } finally {
      page.close()
    }
  }
})

/** 使用一个身份和一个授权应用加载连接页面 */
function connectionsPage(handlers = {}) {
  const workspace = accountWorkspace({
    path: '/apps',
    handlers: {
      /** 列出链接的平台身份 */
      getAccountIdentities: ({ query }) =>
        pageOf([{ id: 'identity', platform: 'wechat' }], query.page),
      /** 列出授权的应用程序 */
      getAccountApps: ({ query }) =>
        pageOf([{ client_id: 'client', name: 'Client', scopes: ['openid'] }], query.page),
      ...handlers,
    },
  })

  const globals = {
    ...workspace.globals,
    /** 提供不随用户语言偏好变化的文本 */
    useContentText: () => ({
      /** 返回原创内容，保持不变 */
      text: (value) => value,
    }),
  }
  const page = mountSetup(`${pages}apps.vue`, globals)
  return { workspace, page, state: page.state }
}

test('identities and applications are read apart and each reports its own failure', async () => {
  let failing = true
  const { page, state } = connectionsPage({
    /** 在测试数据恢复服务之前一直失败 */
    getAccountApps: () => {
      if (failing) throw rejection(503, { publicMessage: 'Unavailable' })
      return pageOf([])
    },
  })
  try {
    await Promise.all([state.loadIdentities(), state.loadApps()])
    assert.equal(state.linked.loaded.value, true)
    assert.equal(state.identities.value.length, 1)
    assert.equal(state.granted.error.value, 'Unavailable')
    assert.equal(state.granted.loaded.value, false)
    assert.equal(state.error.value, '')

    // 仅重新读取失败的列表
    failing = false
    await state.loadApps()
    assert.equal(state.granted.loaded.value, true)
    assert.deepEqual(state.apps.value, [])
    assert.equal(state.platforms.value.wechat, '微信小程序')
  } finally {
    page.close()
  }
})

test('an older session can be revoked after reaching the end of the device list', async () => {
  const rows = [
    sessions[0],
    ...Array.from({ length: 100 }, (_, index) => ({ id: `device-${index}`, current: false })),
  ]
  const { workspace, page, state, finished } = devicePage({
    handlers: {
      /** 返回请求的实时设备切片 */
      getAccountSessions: ({ query }) => pageOf(rows, query.page),
      /** 从测试数据中移除最后列出的会话 */
      deleteAccountSessionsById({ params }) {
        assert.equal(params.id, 'device-99')
        rows.pop()
        return { current_session_ended: false, logout_url: '' }
      },
    },
  })

  try {
    await state.load()
    await state.devices.turn(4)
    assert.equal(state.devices.page.value, 5)
    await state.revoke(state.sessions.value[0])
    assert.equal(state.devices.page.value, 4)
    assert.equal(state.devices.total.value, 100)
    assert.deepEqual(
      workspace.calls.slice(-2).map(({ query }) => query.page),
      [5, 4],
    )
    assert.deepEqual(finished, [])
  } finally {
    page.close()
  }
})

test('device selection and failed operations survive paging and exclude the current device', async () => {
  const rows = [
    sessions[0],
    ...Array.from({ length: 25 }, (_, index) => ({ id: String(index), current: false })),
  ]

  const ended = []
  let fail = true
  const { page, state, workspace } = devicePage({
    handlers: {
      /** 删除一台设备后重新分页，失败项可能移到上一页 */
      getAccountSessions: ({ query }) => pageOf(rows, query.page),
      /** 末页会话仅首次退出失败 */
      deleteAccountSessionsById: ({ params }) => {
        if (fail && params.id === '24') throw rejection(503)
        ended.push(params.id)
        rows.splice(
          rows.findIndex((item) => item.id === params.id),
          1,
        )
        return { current_session_ended: false }
      },
    },
  })

  try {
    await state.load()
    state.toggleSelected('0')
    await state.devices.turn(1)
    state.toggleSelectAll()
    assert.deepEqual(state.selectedIds.value, ['0', '24'])
    await state.devices.turn(-1)
    await state.revokeBatch('selected')
    assert.deepEqual(ended, ['0'])
    assert.deepEqual(state.failedIds.value, ['24'])
    assert.deepEqual(state.selectedIds.value, ['24'])

    // 重试只应处理失败项，退出其他设备不能包含本机
    fail = false
    await state.revokeBatch('retry')
    assert.deepEqual(ended, ['0', '24'])
    assert.deepEqual(state.failedIds.value, [])
    rows.push({ id: 'extra', current: false }, { id: 'last', current: false })
    await state.revokeBatch('others')
    assert.equal(ended.length, 27)
    assert.deepEqual(rows, [sessions[0]])
    assert.equal(workspace.decisions.length, 3)
  } finally {
    page.close()
  }
})

test('unlinking an identity and revoking an application each read their own list again', async () => {
  const { workspace, page, state } = connectionsPage()
  try {
    await Promise.all([state.loadIdentities(), state.loadApps()])
    await state.unlink()
    assert.equal(operations(workspace).includes('deleteAccountIdentitiesById'), false)

    await state.unlink('identity')
    assert.deepEqual(operations(workspace).slice(-2), [
      'deleteAccountIdentitiesById',
      'getAccountIdentities',
    ])
    assert.equal(workspace.decisions[0].title, '解除平台身份')

    await state.revoke('client')
    assert.equal(workspace.decisions[1].title, '撤销应用授权')
    assert.deepEqual(operations(workspace).slice(-2), ['deleteAccountAppsById', 'getAccountApps'])
    assert.deepEqual(workspace.calls.at(-2).params, { id: 'client' })
  } finally {
    page.close()
  }
})
