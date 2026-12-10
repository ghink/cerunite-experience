import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  accountWorkspace,
  fixtureAccount,
  operations,
  rejection,
  renewalRequired,
  settle,
} from './account-fixtures.mjs'
import { deferred } from './shell-fixtures.mjs'
import { loadSource } from './interaction-harness.mjs'

const source = 'apps/account/app/pages/admin/users/index.vue'
const administrator = fixtureAccount({ uid: 'administrator', admin: true })
const stored = ['a', 'b', 'c'].map((uid) => ({ uid, display_name: `User ${uid}` }))

/** 将用户目录与脚本化的操作、回答和地址查询相关联 */
function userDirectory(options = {}) {
  const handlers = {
    /** 列出存储的账号，共六十个，如请求所示 */
    getAdminUsers: ({ query }) => ({ items: stored, total: 60, page: query.page, page_size: 25 }),
    /** 创建账号并为其设置初始密码 */
    postAdminUsers: () => ({ user: { uid: 'created' }, initial_password: 'synthetic-password' }),
    /** 排队邀请 */
    postAdminInvitations: () => ({ queued: true }),
    ...options.handlers,
  }
  const workspace = accountWorkspace({
    user: administrator,
    path: '/admin/users',
    middleware: 'admin',
    query: options.query,
    answers: options.answers,
    handlers,
  })

  Object.assign(
    workspace.globals,
    loadSource('apps/account/app/composables/useUserDirectoryBatch.ts', workspace.globals),
  )
  const page = workspace.mount(source)
  page.state.editor.value = {
    /** 忽略打开测试数据创建对话的请求 */
    showModal() {},
    /** 忽略关闭测试数据创建对话的请求 */
    close() {},
  }
  return { workspace, page, state: page.state }
}

/** 按顺序排列目录中的查询列表 */
function directoryReads(workspace) {
  return workspace.calls
    .filter((call) => call.operation === 'getAdminUsers')
    .map((call) => call.query)
}

/** 填写挂载目录的创建表单 */
function enterAccount(state) {
  state.open()
  state.name.value = 'Pending account'
  state.email.value = 'synthetic@example.test'
  state.verified.value = true
}

test('returning to an already loaded filter withdraws the pending address read', async () => {
  const response = deferred()
  const { workspace, page, state } = userDirectory({
    query: { q: 'original' },
    handlers: {
      /** 延迟第二个地址，并使用其过滤器来识别返回的行 */
      getAdminUsers({ query }) {
        const result = { items: [{ uid: query.q }], total: 1, page: 1, page_size: 25 }
        return query.q === 'pending' ? response.promise.then(() => result) : result
      },
    },
  })

  try {
    await state.directory.start()
    await workspace.navigateTo('/admin/users?q=pending')
    assert.equal(state.directory.loading.value, true)
    await workspace.navigateTo('/admin/users?q=original')
    assert.equal(state.directory.loading.value, false)
    response.resolve()
    await settle()

    assert.equal(workspace.route.fullPath, '/admin/users?q=original')
    assert.equal(state.users.value[0].uid, 'original')
    assert.equal(directoryReads(workspace).length, 2)
  } finally {
    page.close()
  }
})

test('a confirmed directory batch reports partial failures without replaying accepted mutations', async () => {
  const updates = []
  const { workspace, page, state } = userDirectory({
    handlers: {
      /** 防止管理员直接访问批次数据，并为普通账号提供版本信息 */
      getAdminUsers: () => ({
        items: [
          { uid: 'a', updated_at: 'first' },
          { uid: 'b', updated_at: 'second' },
          { uid: 'administrator', admin: true },
        ],
        total: 3,
        page: 1,
        page_size: 25,
      }),
      /** 提交第一个账号，并拒绝第二个账号的过时版本 */
      patchAdminUsersByUid({ params, body }) {
        updates.push({ uid: params.uid, ...body })

        if (params.uid === 'b') throw rejection(409, { publicMessage: 'Version changed' })
        return {}
      },
    },
  })
  try {
    await state.directory.start()
    state.batch.selected.value = ['a', 'b', 'administrator']
    await state.batch.execute('disable')
    assert.deepEqual(updates, [
      { uid: 'a', disabled: true, expected_updated_at: 'first' },
      { uid: 'b', disabled: true, expected_updated_at: 'second' },
    ])
    assert.equal(workspace.decisions.length, 1)
    assert.equal(state.batch.error.value, '此操作成功 1 个，失败 1 个。')
    assert.deepEqual(state.batch.selected.value, ['b', 'administrator'])
    assert.equal(directoryReads(workspace).length, 2)
  } finally {
    page.close()
  }
})

test('sorting, the selected size and a numbered page reach the directory through the address', async () => {
  const query = { sort: 'name_descending', page_size: '50' }
  const { workspace, page, state } = userDirectory({
    query,
    handlers: {
      /** 报告应用的页面大小，以防止页面跳转依赖于默认值 */
      getAdminUsers: ({ query }) => ({
        items: stored,
        total: 120,
        page: query.page,
        page_size: query.page_size || 25,
      }),
    },
  })
  try {
    await state.directory.start()

    assert.deepEqual(directoryReads(workspace), [
      { page: 1, sort: 'name_descending', page_size: 50 },
    ])
    assert.equal(state.totalPages.value, 3)
    assert.equal(state.nameOrder.value, 'descending')
    state.jumpTo.value = 3
    await state.jump()
    assert.equal(directoryReads(workspace)[1].page, 3)
    assert.equal(state.page.value, 3)
    await state.sortColumn('registration')
    assert.deepEqual(directoryReads(workspace)[2], { page: 1, sort: 'newest', page_size: 50 })
    assert.equal(state.registrationOrder.value, 'descending')
  } finally {
    page.close()
  }
})

test('a batch with only version conflicts refreshes its selected accounts before another confirmation', async () => {
  let revision = 'first'
  const revisions = []

  const { workspace, page, state } = userDirectory({
    answers: [true, true],
    handlers: {
      /** 列出所选账号的最新存储版本 */
      getAdminUsers: () => ({
        items: [{ uid: 'a', updated_at: revision }],
        total: 1,
        page: 1,
        page_size: 25,
      }),
      /** 仅接受将当前账号名称更名的变更 */
      patchAdminUsersByUid: ({ body }) => {
        revisions.push(body.expected_updated_at)
        if (body.expected_updated_at !== revision)
          throw rejection(409, { errorCode: 'user_profile_changed' })
      },
    },
  })

  try {
    await state.directory.start()
    state.batch.selected.value = ['a']
    revision = 'second'
    await state.batch.execute('disable')
    assert.equal(directoryReads(workspace).length, 2)
    assert.deepEqual(state.batch.selected.value, ['a'])
    assert.match(state.batch.error.value, /核对最新信息/)
    await state.batch.execute('disable')
    assert.deepEqual(revisions, ['first', 'second'])
    assert.equal(workspace.decisions.length, 2)
    assert.deepEqual(state.batch.selected.value, [])
  } finally {
    page.close()
  }
})

test('an initial password must be collected before another account is created or the page is left', async () => {
  const { workspace, page, state } = userDirectory({ answers: [false, true] })
  /** 统计迄今为止发送的账号创建数量 */
  const creations = () => operations(workspace).filter((name) => name === 'postAdminUsers').length
  try {
    await state.directory.start()
    enterAccount(state)
    await state.create()
    assert.equal(state.password.value, 'synthetic-password')
    assert.equal(state.createdUID.value, 'created')
    assert.equal(state.creationOpen.value, false)
    assert.equal(state.success.value, '用户已创建。保存初始密码后，可进入用户详情继续设置。')

    // 在密码收集期间，该形式和其他创作都无法使用
    state.open()
    assert.equal(state.creationOpen.value, false)
    await state.create()
    assert.equal(creations(), 1)
    assert.equal(await workspace.leave(), false)
    assert.equal(workspace.decisions[0].message, '凭据尚未确认保存，确认离开并放弃当前显示？')
    assert.equal(await workspace.leave(), true)

    state.clearPassword()
    enterAccount(state)
    await state.create()
    assert.equal(creations(), 2)
  } finally {
    page.close()
  }
  assert.equal(state.password.value, '')
})

test('creating an account keeps the directory filters and retains the password when the first page fails', async () => {
  let failing = false
  const { workspace, page, state } = userDirectory({
    query: { q: 'zhang', page: '2' },
    handlers: {
      /** 在测试数据停止服务之前，持续提供该目录服务 */
      getAdminUsers: ({ query }) => {
        if (failing) throw renewalRequired()
        return { items: stored, total: 60, page: query.page, page_size: 25 }
      },
    },
  })
  try {
    await state.directory.start()
    failing = true
    enterAccount(state)
    await state.create()
    assert.deepEqual(directoryReads(workspace).at(-1), { page: 1, q: 'zhang' })
    assert.equal(state.password.value, 'synthetic-password')
    assert.equal(state.directory.error.value, 'Verify again')
    assert.equal(state.error.value, '')

    // 失败的读取操作保持目录的当前状态，不会要求重新创建
    assert.equal(state.page.value, 2)
    assert.deepEqual(
      { ...state.directory.filters.value },
      {
        q: 'zhang',
        disabled: '',
        admin: '',
        sort: '',
        page_size: '',
      },
    )
    assert.equal(workspace.globals.useReauthentication().pending.value, null)
  } finally {
    page.close()
  }
})

test('an initial password that arrives after the page was left is not shown', async () => {
  const creation = deferred()
  const { page, state } = userDirectory({
    handlers: {
      /** 在测试数据释放之前，保留创建的账号 */
      postAdminUsers: () => creation.promise,
    },
  })
  enterAccount(state)
  const creating = state.create()
  await settle()
  page.close()
  creation.resolve({ user: { uid: 'created' }, initial_password: 'late-synthetic-password' })
  await creating
  assert.equal(state.password.value, '')
})

test('account creation keeps its fields through verification and continues only when asked', async () => {
  let attempts = 0
  const { workspace, page, state } = userDirectory({
    handlers: {
      /** 请求一次最近的身份验证，然后创建账号 */
      postAdminUsers: () => {
        if (++attempts === 1) throw renewalRequired()
        return { user: { uid: 'created' }, initial_password: 'synthetic-password' }
      },
    },
  })
  const verification = workspace.globals.useReauthentication()
  /** 列出迄今为止发送的所有账号创建请求的内容 */
  const bodies = () =>
    workspace.calls.filter((call) => call.operation === 'postAdminUsers').map((call) => call.body)
  try {
    enterAccount(state)
    await state.create()
    assert.equal(state.email.value, 'synthetic@example.test')
    assert.equal(state.creationOpen.value, true)
    assert.equal(verification.pending.value.reason, 'recent')

    // 仅进行验证并不能发送任何内容；明确的后续操作会重复相同的请求
    await verification.verified(verification.pending.value)
    assert.equal(attempts, 1)
    await verification.resume()
    assert.equal(attempts, 2)
    assert.deepEqual(bodies()[1], bodies()[0])
    assert.equal(state.creationOpen.value, false)
    assert.equal(state.password.value, 'synthetic-password')
  } finally {
    verification.clear()
    page.close()
  }
})

test('cancelling account creation withdraws a continuation that awaits verification', async () => {
  const { workspace, page, state } = userDirectory({
    handlers: {
      /** 始终要求进行最近的身份验证 */
      postAdminUsers: () => {
        throw renewalRequired()
      },
    },
  })
  const verification = workspace.globals.useReauthentication()
  try {
    enterAccount(state)
    await state.create()

    assert.ok(verification.pending.value)
    state.cancelCreation()
    assert.equal(verification.pending.value, null)
    assert.equal(state.email.value, '')
    await verification.resume()
    assert.equal(operations(workspace).filter((name) => name === 'postAdminUsers').length, 1)
  } finally {
    verification.clear()
    page.close()
  }
})

test('an invitation keeps what was entered during its request and clears only an unchanged form', async () => {
  const first = deferred()
  let requests = 0
  const { workspace, page, state } = userDirectory({
    handlers: {
      /** 跳过第一次邀请，接受第二次邀请 */
      postAdminInvitations: () => (++requests === 1 ? first.promise : { queued: true }),
    },
  })
  /** 列出迄今为止发送的邀请的详细信息 */
  const invitations = () =>
    workspace.calls
      .filter((call) => call.operation === 'postAdminInvitations')
      .map((call) => call.body)

  try {
    state.inviteEmail.value = 'first@example.test'
    state.inviteName.value = 'First'
    const sending = state.invite()
    await settle()
    state.inviteEmail.value = 'later@example.test'
    state.inviteName.value = 'Later'
    first.resolve({ queued: true })
    await sending
    assert.deepEqual(invitations()[0], { email: 'first@example.test', display_name: 'First' })
    assert.equal(state.inviteEmail.value, 'later@example.test')
    assert.equal(state.invitationDraft.dirty.value, true)

    await state.invite()
    assert.deepEqual(invitations()[1], { email: 'later@example.test', display_name: 'Later' })
    assert.equal(state.inviteEmail.value, '')
    assert.equal(state.invitationDraft.dirty.value, false)
  } finally {
    page.close()
  }
})
