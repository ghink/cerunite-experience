import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  accountWorkspace,
  fixtureAccount,
  operations,
  rejection,
  renewalRequired,
} from './account-fixtures.mjs'

const source = 'apps/account/app/pages/admin/deletion-requests.vue'
const administrator = fixtureAccount({ uid: 'administrator', admin: true })
const pending = { id: 'request', user_uid: 'target', status: 'pending', user_exists: true }

/** 描述了一个包含待处理请求的审核列表中的一页内容 */
function listed(total, page = 1) {
  return { items: [pending], total, page, page_size: 20 }
}

/** 针对脚本化的操作和地址查询，挂载删除审查页面 */
function deletionReview(options = {}) {
  const handlers = {
    /** 在 41 个请求中列出一个待处理的请求 */
    getAdminDeletionRequests: ({ query }) => listed(41, query.page),
    /** 接受审核 */
    postAdminUsersByUidDeletionRequestsByIdReview: () => ({ ok: true }),
    ...options.handlers,
  }
  const workspace = accountWorkspace({
    user: administrator,
    path: '/admin/deletion-requests',
    middleware: 'admin',
    query: options.query,
    handlers,
  })
  const page = workspace.mount(source)

  page.state.editor.value = {
    /** 忽略打开测试数据评审对话的请求 */
    showModal() {},
    /** 忽略关闭测试数据审查对话的请求 */
    close() {},
  }
  return { workspace, page, state: page.state }
}

/** 列出请求的读取查询，按顺序排列 */
function requestReads(workspace) {
  return workspace.calls
    .filter((call) => call.operation === 'getAdminDeletionRequests')
    .map((call) => call.query)
}

/** 列出迄今为止发送的审核记录 */
function reviews(workspace) {
  const operation = 'postAdminUsersByUidDeletionRequestsByIdReview'
  return workspace.calls.filter((call) => call.operation === operation)
}

test('the review list starts with pending requests and sends an empty state for every request', async () => {
  const { workspace, page, state } = deletionReview()
  try {
    await state.requests.start()
    assert.deepEqual(requestReads(workspace), [{ page: 1, status: 'pending' }])
    assert.equal(state.filters.status, 'pending')
    assert.deepEqual(workspace.navigation, [])

    // 每个请求都是由一个明确的空状态来选择的，这个地址会保持这一状态
    state.filters.status = ''
    await state.requests.search()
    assert.deepEqual(requestReads(workspace)[1], { page: 1, status: '' })
    assert.equal(workspace.route.fullPath, '/admin/deletion-requests?status=')
    await state.requests.turn(1)
    assert.deepEqual(requestReads(workspace)[2], { page: 2, status: '' })
    assert.equal(state.page.value, 2)
  } finally {
    page.close()
  }
})

test('the address restores the selected state and page of the review list', async () => {
  const { workspace, page, state } = deletionReview({ query: { status: 'rejected', page: '2' } })
  try {
    await state.requests.start()
    assert.deepEqual(requestReads(workspace), [{ page: 2, status: 'rejected' }])
    assert.equal(state.filters.status, 'rejected')
    assert.equal(state.page.value, 2)
  } finally {
    page.close()
  }
})

test('requests that could not be read are a failure with a way to repeat the read', async () => {
  let failing = true
  const { page, state } = deletionReview({
    handlers: {
      /** 在测试数据恢复服务之前一直失败 */
      getAdminDeletionRequests: () => {
        if (failing) throw rejection(503, { publicMessage: 'Unavailable' })
        return listed(1)
      },
    },
  })
  try {
    await state.requests.start()
    assert.equal(state.requests.error.value, 'Unavailable')
    assert.equal(state.requests.loaded.value, false)
    assert.equal(state.error.value, '')

    failing = false
    await state.requests.retry()
    assert.equal(state.requests.loaded.value, true)
    assert.equal(state.items.value.length, 1)
  } finally {
    page.close()
  }
})

test('a review keeps its reason through verification, continues only when asked and reads the list from its first page', async () => {
  let attempts = 0
  const { workspace, page, state } = deletionReview({
    query: { page: '3' },
    handlers: {
      /** 请求一次最近的身份验证，然后接受审核 */
      postAdminUsersByUidDeletionRequestsByIdReview: () => {
        if (++attempts === 1) throw renewalRequired()
        return { ok: true }
      },
    },
  })
  const verification = workspace.globals.useReauthentication()
  try {
    await state.requests.start()
    state.open(pending, 'reject')
    state.reason.value = 'Please confirm the request'
    await state.review()
    assert.equal(state.reason.value, 'Please confirm the request')
    assert.equal(state.selected.value.id, 'request')
    assert.equal(reviews(workspace).length, 1)

    // 仅进行验证并不能产生任何结果；需要明确的后续操作才能重复审查
    await verification.verified(verification.pending.value)
    assert.equal(reviews(workspace).length, 1)
    await verification.resume()
    assert.equal(reviews(workspace).length, 2)
    assert.deepEqual(reviews(workspace)[1].params, { uid: 'target', id: 'request' })
    assert.equal(reviews(workspace)[1].body.reason, 'Please confirm the request')
    assert.equal(state.selected.value, null)
    assert.equal(state.reason.value, '')
    assert.deepEqual(requestReads(workspace).at(-1), { page: 1, status: 'pending' })
    assert.equal(state.success.value, '注销申请已驳回，账号保持正常。')
  } finally {
    verification.clear()
    page.close()
  }
})

test('cancelling a review withdraws a continuation that awaits verification', async () => {
  const { workspace, page, state } = deletionReview({
    handlers: {
      /** 始终要求进行最近的身份验证 */
      postAdminUsersByUidDeletionRequestsByIdReview: () => {
        throw renewalRequired()
      },
    },
  })
  const verification = workspace.globals.useReauthentication()
  try {
    state.open(pending, 'approve')
    state.confirmUID.value = 'target'
    await state.review()
    assert.equal(state.confirmUID.value, 'target')
    assert.ok(verification.pending.value)

    state.cancelReview()
    assert.equal(verification.pending.value, null)
    await verification.resume()
    assert.equal(reviews(workspace).length, 1)
    assert.equal(state.selected.value, null)
  } finally {
    verification.clear()
    page.close()
  }
})

test('an accepted review is reported even when the list cannot be read again', async () => {
  let failing = false
  const { workspace, page, state } = deletionReview({
    handlers: {
      /** 在测试数据执行完毕之前，持续执行该列表 */
      getAdminDeletionRequests: () => {
        if (failing) throw rejection(503, { publicMessage: 'Unavailable' })
        return listed(1)
      },
    },
  })
  try {
    await state.requests.start()
    failing = true
    state.open(pending, 'approve')
    state.confirmUID.value = 'target'
    await state.review()

    assert.deepEqual(operations(workspace).slice(-2), [
      'postAdminUsersByUidDeletionRequestsByIdReview',
      'getAdminDeletionRequests',
    ])
    assert.equal(state.success.value, '审核已通过，账号已注销。')
    assert.equal(state.error.value, '')
    assert.equal(state.requests.error.value, 'Unavailable')
  } finally {
    page.close()
  }
})
