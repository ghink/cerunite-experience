import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as vue from 'vue'
import { loadSource } from './interaction-harness.mjs'
import {
  accountWorkspace,
  fixtureAccount,
  operations,
  rejection,
  settle,
} from './account-fixtures.mjs'
import { deferred, useLocale } from './shell-fixtures.mjs'

const pages = [
  { source: 'apps/account/app/pages/tokens.vue', list: 'getAccountPersonalTokens' },
  { source: 'apps/account/app/pages/admin/credentials.vue', list: 'getAdminManagementCredentials' },
]
const issued = { token: 'synthetic-secret', client_secret: 'synthetic-secret' }
const credential = { id: 'token', client_id: 'machine', name: 'Deploy', expires_at: '2999-01-01' }

/** 加载一个可配置发放操作的凭据页面 */
function credentialPage(page, options = {}) {
  /** 颁发测试数据密钥 */
  const issue = options.issue || (() => issued)
  const names = {
    'apps/account/app/pages/tokens.vue': [
      'postAccountPersonalTokens',
      'postAccountPersonalTokensByIdRotate',
      'deleteAccountPersonalTokensById',
    ],
    'apps/account/app/pages/admin/credentials.vue': [
      'postAdminManagementCredentials',
      'postAdminManagementCredentialsByIdRotate',
      'deleteAdminManagementCredentialsById',
    ],
  }
  const handlers = Object.fromEntries(names[page.source].map((name) => [name, issue]))

  /** 列出存储的凭据，除非测试数据提供了其他读取方式 */
  handlers[page.list] = async (input) => {
    const result = options.read ? await options.read(input) : { items: [credential] }
    return { total: result.items.length, page: input.query.page, page_size: 25, ...result }
  }
  const workspace = accountWorkspace({
    user: fixtureAccount({ admin: true }),
    path: page.source.includes('/admin/') ? '/admin/credentials' : '/tokens',
    middleware: page.source.includes('/admin/') ? 'admin' : 'auth',
    answers: options.answers,
    handlers,
  })
  const mounted = workspace.mount(page.source)
  return { workspace, page: mounted, state: mounted.state }
}

for (const page of pages) {
  const name = page.source.split('/').at(-1)

  test(`${name}: a secret that awaits collection blocks issuing, rotating and revoking`, async () => {
    const { workspace, page: mounted, state } = credentialPage(page, { answers: [false, true] })
    try {
      await state.load()
      await state.create()
      assert.equal(state.issued.value, 'synthetic-secret')
      const sent = workspace.calls.length

      // 没有其他内容被发送，离开页面时会先询问
      await state.create()
      await state.rotate(credential)
      await state.revoke(credential)
      assert.equal(workspace.calls.length, sent)
      assert.equal(state.issued.value, 'synthetic-secret')
      assert.equal(await workspace.leave(), false)
      assert.equal(await workspace.leave(), true)

      state.clearSecret()
      assert.equal(state.uncollected.value, false)
      await state.create()
      assert.equal(workspace.calls.length, sent + 2)
    } finally {
      mounted.close()
    }
    assert.equal(state.issued.value, '')
  })

  test(`${name}: a secret that arrives after the page was left is not shown`, async () => {
    const issue = deferred()
    const { page: mounted, state } = credentialPage(page, {
      /** 在测试数据发布之前隐藏秘密 */
      issue: () => issue.promise,
    })
    const creating = state.create()
    await settle()
    mounted.close()
    issue.resolve(issued)
    await creating
    assert.equal(state.issued.value, '')
  })

  test(`${name}: an issued secret stays when the list cannot be read again, and the list says so`, async () => {
    let failing = false
    const {
      workspace,
      page: mounted,
      state,
    } = credentialPage(page, {
      /** 在测试数据执行完毕之前，持续执行该列表 */
      read: () => {
        if (failing) throw rejection(503, { publicMessage: 'Unavailable' })
        return { items: [credential] }
      },
    })
    try {
      await state.load()

      assert.equal(state.inventory.loaded.value, true)
      failing = true
      await state.create()
      assert.equal(state.issued.value, 'synthetic-secret')
      assert.equal(state.inventory.error.value, 'Unavailable')
      assert.equal(state.error.value, '')
      assert.equal(state.items.value.length, 1)

      // 当请求时，会再次读取列表
      failing = false
      await state.load()
      assert.equal(state.inventory.error.value, '')
      assert.equal(operations(workspace).at(-1), page.list)
    } finally {
      mounted.close()
    }
  })

  test(`${name}: a list that could not be read is a failure, not an empty list`, async () => {
    const { page: mounted, state } = credentialPage(page, {
      /** 总是失败 */
      read: () => {
        throw rejection(503, { publicMessage: 'Unavailable' })
      },
    })
    try {
      await state.load()
      assert.equal(state.inventory.error.value, 'Unavailable')
      assert.equal(state.inventory.loaded.value, false)
      assert.deepEqual(state.items.value, [])
    } finally {
      mounted.close()
    }
  })
}

test('management credential history remains available beyond the former list limit', async () => {
  const history = { ...credential, client_id: 'historical', revoked_at: '2026-11-16T09:00:00Z' }
  const { workspace, page, state } = credentialPage(pages[1], {
    /** 描述了该测试数据中的第一个活动优先页面 */
    read: ({ query: { page } }) => ({ items: page === 1 ? [credential] : [history], total: 207 }),
  })
  try {
    await state.load()
    assert.deepEqual(state.items.value, [credential])
    assert.equal(state.inventory.total.value, 207)
    await state.inventory.turn(8)
    assert.deepEqual(workspace.calls.at(-1).query, { page: 9 })
    assert.deepEqual(state.items.value, [history])
    assert.equal(state.inventory.hasPrevious.value, true)
    assert.equal(state.inventory.hasNext.value, false)
  } finally {
    page.close()
  }
})

test('a second revoke click keeps the first confirmation and sends one change', async () => {
  const answer = deferred()
  const { workspace, page, state } = credentialPage(pages[1], { answers: [answer.promise] })
  try {
    const first = state.revoke(credential)
    await state.revoke(credential)
    assert.equal(workspace.decisions.length, 1)
    assert.deepEqual(operations(workspace), [])
    answer.resolve(true)
    await first
    assert.deepEqual(operations(workspace), [
      'deleteAdminManagementCredentialsById',
      'getAdminManagementCredentials',
    ])
  } finally {
    page.close()
  }
})

/** 为凭据持有者加载可观察的浏览器监听器，设置保护和决策 */
function credentialHolder(answers = []) {
  const listeners = new Map()
  const guards = []
  const updates = []
  const decisions = []
  const scope = vue.effectScope()
  const globals = {
    ...vue,
    useLocale,
    /** 一次性执行挂载钩子 */
    onMounted: (hook) => hook(),
    /** 收集每条路由-离开守卫 */
    onBeforeRouteLeave: (guard) => guards.push(guard),
    /** 在当前路由内收集每个 Guards 的变化 */
    onBeforeRouteUpdate: (guard) => updates.push(guard),
    /** 根据剧本中的决策做出相应的回应 */
    useConfirmation: () => ({
      /** 记录一个决策并作出回应 */
      confirm: async (request) => {
        decisions.push(request)

        return answers.shift() ?? true
      },
    }),
    window: {
      /** 注册浏览器监听器 */
      addEventListener: (name, listener) => listeners.set(name, listener),
      /** 移除浏览器监听器 */
      removeEventListener: (name) => listeners.delete(name),
    },
  }
  const source = 'layers/ui/app/composables/useOneTimeCredential.ts'
  const holder = scope.run(() => loadSource(source, globals).useOneTimeCredential())
  return { holder, listeners, guards, updates, decisions, scope, globals }
}

test('changing resources protects credentials and drafts while switching tabs keeps both', async () => {
  const { holder, updates, decisions, scope, globals } = credentialHolder([false, false])
  try {
    holder.accept('held-fixture')
    const { useUnsavedChangesGuard } = loadSource(
      'layers/ui/app/composables/useUnsavedChangesGuard.ts',
      globals,
    )
    scope.run(() => useUnsavedChangesGuard(() => true))
    const current = { path: '/admin/clients/one', query: {} }
    for (const guard of updates) {
      assert.equal(await guard({ ...current, query: { tab: 'security' } }, current), true)
      assert.equal(await guard({ path: '/admin/clients/two' }, current), false)
    }
    assert.equal(decisions.length, 2)
  } finally {
    scope.stop()
  }
})

/** 向监听器发送页面关闭事件，并报告是否发生了阻止情况 */
function closingPrevented(listener) {
  let prevented = false
  listener({
    /** 记录监听器阻止了关闭操作 */
    preventDefault: () => {
      prevented = true
    },
  })
  return prevented
}

test('a held secret is never replaced, guards both ways of leaving and is forgotten with its owner', async () => {
  const { holder, listeners, guards, decisions, scope } = credentialHolder([false, true])
  assert.equal(await guards[0](), true)
  assert.equal(closingPrevented(listeners.get('beforeunload')), false)

  assert.equal(holder.accept('first-secret'), true)
  assert.equal(holder.accept('second-secret'), false)
  assert.equal(holder.secret.value, 'first-secret')
  assert.equal(holder.pending.value, true)

  // 通过共享对话离开并关闭页面，使用的是浏览器警告功能
  assert.equal(await guards[0](), false)
  assert.equal(decisions[0].danger, true)
  assert.equal(await guards[0](), true)
  assert.equal(closingPrevented(listeners.get('beforeunload')), true)

  holder.clear()
  assert.equal(holder.pending.value, false)
  assert.equal(holder.accept('third-secret'), true)
  scope.stop()
  assert.equal(holder.secret.value, '')
  assert.equal(listeners.has('beforeunload'), false)
  assert.equal(holder.accept('late-secret'), false)
})
