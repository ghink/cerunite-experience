import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as vue from 'vue'
import {
  accountWorkspace,
  actionFeedback,
  allowPasskey,
  fixtureAccount,
  operations,
  recordFocus,
  rejection,
  renewalRequired,
  sessionEnded,
  settle,
  verificationPrompt,
} from './account-fixtures.mjs'
import { deferred } from './shell-fixtures.mjs'

const administrator = fixtureAccount({ uid: 'administrator', admin: true, totp_enabled: true })

test('a late anonymous read cannot discard the newer account session', async () => {
  const old = deferred()
  const current = deferred()
  const responses = [old, current]
  const workspace = accountWorkspace({
    handlers: {
      /** 按测试指定的完成顺序返回并发会话读取结果 */
      getAuthSession: () => responses.shift().promise,
    },
  })
  const account = workspace.globals.useAccount()
  const stale = account.refresh()
  const fresh = workspace.globals.useAccount().refresh()
  current.resolve({ user: administrator, csrf_token: 'new-proof' })
  await fresh
  old.reject(sessionEnded())
  assert.equal((await stale).user.uid, administrator.uid)
  assert.equal(account.user.value.uid, administrator.uid)
  assert.equal(account.csrf.value, 'new-proof')
})

test('sign-out invalidates pending account and administrator reads', async () => {
  const accountRead = deferred()
  const administratorRead = deferred()
  const workspace = accountWorkspace({
    user: administrator,
    handlers: {
      /** 在注销时保留账号 */
      getAuthSession: () => accountRead.promise,
      /** 在管理员注销后保持读取状态 */
      getAdminAuthSession: () => administratorRead.promise,
    },
  })
  const account = workspace.globals.useAccount()
  const admin = workspace.globals.useAdmin()
  const pending = Promise.all([account.refresh(), admin.refresh()])

  await account.logout()
  accountRead.resolve({ user: administrator, csrf_token: 'old-account-proof' })
  administratorRead.resolve({ user: administrator, csrf_token: 'old-admin-proof' })
  assert.deepEqual(await pending, [null, null])
  assert.equal(account.user.value, null)
  assert.equal(admin.user.value, null)
  assert.equal(account.csrf.value, '')
  assert.equal(admin.csrf.value, '')
})

test('an expired administrator session can leave and an expired account can sign out', async () => {
  const completed = []
  const workspace = accountWorkspace({
    user: administrator,
    /** 记录回退注销的后续操作 */
    finishLogout: (result) => completed.push(result),
    handlers: {
      /** 在账号会话已经过期后拒绝注销 */
      postAuthLogout: () => {
        throw sessionEnded()
      },
      /** 在管理员权限已经终止后拒绝注销 */
      postAdminAuthLogout: () => {
        throw rejection(403, { errorCode: 'administrator_authentication_required' })
      },
    },
  })

  const account = workspace.globals.useAccount()
  const admin = workspace.globals.useAdmin()
  await admin.leave()
  assert.equal(admin.user.value, null)
  assert.equal(admin.csrf.value, '')
  assert.equal(account.user.value.uid, administrator.uid)
  assert.equal(workspace.navigation.at(-1), '/')

  await account.logout()
  assert.equal(account.user.value, null)
  assert.equal(account.csrf.value, '')
  assert.deepEqual(completed, [undefined])
})

test('a read begun before renewed authentication cannot restore its earlier request proof', async () => {
  const response = deferred()
  const workspace = accountWorkspace({
    user: administrator,
    handlers: {
      /** 保存了会话凭证变更前的快照 */
      getAuthSession: () => response.promise,
    },
  })
  const account = workspace.globals.useAccount()
  const pending = account.refresh()
  account.acceptProof('renewed-proof')
  response.resolve({ user: administrator, csrf_token: 'old-proof' })
  assert.equal((await pending).csrf_token, 'renewed-proof')
  assert.equal(account.csrf.value, 'renewed-proof')
})

/** 在会话恢复之前，构建一个会失败并导致拒绝的操作 */
function protectedAction(workspace, audience, failure = sessionEnded) {
  const attempts = []
  /** 记录一次尝试，并在会话缺失时拒绝该尝试 */
  async function action() {
    attempts.push(audience)
    if (!workspace.sessions[audience]) throw failure()
  }
  return { attempts, action }
}

/** 启动一个页面的提示和反馈，并运行一个会话已结束的动作 */
async function interrupted(workspace, audience = 'account', options) {
  const prompt = verificationPrompt(workspace)
  const verification = workspace.globals.useReauthentication()
  const feedback = actionFeedback(workspace, options)
  const { attempts, action } = protectedAction(workspace, audience)
  workspace.sessions[audience] = null

  await feedback.run(action, 'Saved')
  await settle()
  /** 处理页面反馈和提示 */
  function close() {
    feedback.close()
    prompt.close()
  }
  return { prompt, verification, feedback, attempts, action, close }
}

test('an ended session is recognised by its stable key and by status alone on an older server', () => {
  const { authenticationRequired } = accountWorkspace().globals
  assert.equal(authenticationRequired(sessionEnded()), true)
  assert.equal(authenticationRequired(rejection(401)), true)
  assert.equal(
    authenticationRequired(rejection(401, { errorCode: 'authentication_denied' })),
    false,
  )
  assert.equal(
    authenticationRequired(rejection(401, { errorKey: 'verified_contact_missing' })),
    false,
  )
  assert.equal(authenticationRequired(renewalRequired()), false)
  assert.equal(authenticationRequired(rejection(403)), false)
  assert.equal(authenticationRequired(new Error('unexpected')), false)
})

test('an ended account session is restored in place and the draft is saved after explicit continuation', async () => {
  const workspace = accountWorkspace({ path: '/profile' })
  const draft = vue.ref('edited display name')
  const page = await interrupted(workspace)
  const focused = []
  recordFocus(page.prompt.state.resumeControl, focused, 'resume')
  allowPasskey(workspace, { account: workspace.globals.useAccount().user.value })

  try {
    assert.equal(page.verification.pending.value.reason, 'session')
    assert.equal(page.feedback.error.value, '')
    assert.equal(page.prompt.element.open, true)
    assert.equal(page.prompt.state.title.value, '登录状态已失效')
    assert.equal(workspace.globals.useAccount().user.value.uid, 'fixture-account')

    // 在同一账号下再次登录，且不要离开页面
    await page.prompt.state.verify(true)
    assert.deepEqual(workspace.passkeys, ['assertion'])
    assert.equal(page.verification.pending.value.verified, true)
    assert.equal(workspace.globals.useAccount().csrf.value, 'account-token')
    assert.deepEqual(focused, ['resume'])
    assert.deepEqual(page.attempts, ['account'])

    await page.verification.resume()
    assert.deepEqual(page.attempts, ['account', 'account'])
    assert.equal(page.feedback.success.value, 'Saved')
    assert.equal(draft.value, 'edited display name')
    assert.deepEqual(workspace.navigation, [])
  } finally {
    page.close()
  }
})

test('a dismissed passkey prompt keeps the interrupted action waiting without an error', async () => {
  const dismissal = Object.assign(new Error('dismissed'), { name: 'NotAllowedError' })
  const workspace = accountWorkspace({ path: '/profile', passkey: { failure: dismissal } })
  const page = await interrupted(workspace)
  allowPasskey(workspace, { account: workspace.globals.useAccount().user.value })

  try {
    await page.prompt.state.verify(true)
    assert.deepEqual(workspace.passkeys, ['assertion'])
    assert.deepEqual(operations(workspace).slice(-1), ['postAuthPasskeyBegin'])
    assert.equal(page.verification.pending.value.verified, false)
    assert.equal(page.prompt.state.error.value, '')
    assert.equal(page.prompt.element.open, true)
    assert.deepEqual(page.attempts, ['account'])
  } finally {
    page.close()
  }
})

test('a browser without passkeys is told so and keeps the way to the sign-in page', async () => {
  const workspace = accountWorkspace({ path: '/profile', passkey: { supported: false } })
  const page = await interrupted(workspace)
  const focused = []
  recordFocus(page.prompt.state.leaveControl, focused, 'sign-in')

  try {
    assert.equal(page.prompt.state.passkeys, false)
    assert.equal(page.prompt.state.passkeyRequired.value, true)
    assert.equal(page.prompt.state.signInOffered.value, true)
    await page.prompt.state.focusStep()
    assert.deepEqual(focused, ['sign-in'])
  } finally {
    page.close()
  }
})

test('cancelling clears the stale session state and a later attempt still offers recovery', async () => {
  const workspace = accountWorkspace({ path: '/profile' })
  const page = await interrupted(workspace)
  const account = workspace.globals.useAccount()

  try {
    account.csrf.value = 'stale-token'
    page.prompt.state.cancel()
    await settle()
    assert.equal(page.verification.pending.value, null)
    assert.equal(page.prompt.element.open, false)
    assert.equal(account.user.value, null)
    assert.equal(account.csrf.value, '')

    await page.feedback.run(page.action, 'Saved')
    await settle()
    assert.equal(page.verification.pending.value.reason, 'session')
    assert.equal(page.verification.pending.value.uid, 'fixture-account')
    assert.equal(page.feedback.error.value, '')
  } finally {
    page.close()
  }
})

test('leaving for sign-in keeps the return address and clears the stale session state', async () => {
  const workspace = accountWorkspace({ path: '/profile' })
  const page = await interrupted(workspace)

  try {
    await page.prompt.state.leave()
    await settle()
    assert.deepEqual(workspace.navigation, [{ path: '/login', query: { next: '/profile' } }])
    assert.equal(page.verification.pending.value, null)
    assert.equal(workspace.globals.useAccount().user.value, null)
  } finally {
    page.close()
  }
})

test('signing in as a different account never resumes the interrupted action', async () => {
  const workspace = accountWorkspace({ path: '/profile' })
  const page = await interrupted(workspace)
  allowPasskey(workspace, { account: fixtureAccount({ uid: 'someone-else' }) })

  try {
    await page.prompt.state.verify(true)
    assert.match(page.prompt.state.error.value, /当前登录账号已改变/)
    assert.equal(page.verification.pending.value.verified, false)
    await page.verification.resume()
    assert.deepEqual(page.attempts, ['account'])
  } finally {
    page.close()
  }
})

test('a rejected credential with a live session stays an ordinary error', async () => {
  const workspace = accountWorkspace({ path: '/security' })
  const prompt = verificationPrompt(workspace)
  const verification = workspace.globals.useReauthentication()
  const feedback = actionFeedback(workspace)

  try {
    // 当前服务器的确切失败代码不需要会话检查
    await feedback.run(async () => {
      throw rejection(401, { errorCode: 'authentication_denied', publicMessage: 'Denied' })
    })
    assert.equal(feedback.error.value, 'Denied')
    assert.equal(verification.pending.value, null)
    assert.deepEqual(operations(workspace), [])

    // 从旧服务器获取的基础状态与实时会话进行对比验证
    await feedback.run(async () => {
      throw rejection(401, { publicMessage: 'Authentication failed' })
    })
    assert.equal(feedback.error.value, 'Authentication failed')
    assert.equal(verification.pending.value, null)
    assert.deepEqual(operations(workspace), ['getAuthSession'])
  } finally {
    feedback.close()
    prompt.close()
  }
})

test('a page that manages its own sign-in keeps the failure of an ended session', async () => {
  const workspace = accountWorkspace({ path: '/authorize', middleware: null })
  const page = await interrupted(workspace)

  try {
    assert.equal(page.verification.pending.value, null)
    assert.equal(page.feedback.error.value, 'Sign in first')
    assert.deepEqual(operations(workspace), [])
  } finally {
    page.close()
  }
})

test('an expired administrator session is restored in place with a second-factor code', async () => {
  const workspace = accountWorkspace({
    user: administrator,
    path: '/admin/settings',
    middleware: 'admin',
  })
  const draft = vue.ref('unsaved template')
  /** 拒绝来自最近未验证的账号会话的升级 */
  workspace.handlers.postAdminAuthElevate = () => {
    throw rejection(403, { publicMessage: 'Second factor required' })
  }
  /** 接受第二个验证因素并创建新的管理员会话 */
  workspace.handlers.postAdminAuthTotp = () => {
    workspace.sessions.admin = administrator
    return {}
  }
  const page = await interrupted(workspace, 'admin')
  const focused = []
  recordFocus(page.prompt.state.factorInput, focused, 'factor')

  try {
    assert.equal(page.verification.pending.value.reason, 'administrator')
    assert.equal(page.verification.pending.value.verified, false)
    assert.equal(page.prompt.state.title.value, '管理会话已过期')
    assert.equal(page.prompt.state.error.value, '')
    assert.equal(workspace.globals.useAccount().user.value.uid, 'administrator')

    page.prompt.state.factorCode.value = '123456'
    await page.prompt.state.verify()
    const elevation = workspace.calls.find((entry) => entry.operation === 'postAdminAuthTotp')
    assert.deepEqual(elevation, {
      scope: 'account',
      operation: 'postAdminAuthTotp',
      body: { code: '123456' },
      params: undefined,
    })
    assert.equal(page.verification.pending.value.verified, true)
    assert.equal(workspace.globals.useAdmin().csrf.value, 'admin-token')
    assert.equal(page.prompt.state.factorCode.value, '')

    await page.verification.resume()
    assert.deepEqual(page.attempts, ['admin', 'admin'])
    assert.equal(draft.value, 'unsaved template')
    assert.deepEqual(workspace.navigation, [])
  } finally {
    page.close()
  }
})

test('recent account verification restores the administrator session without another prompt', async () => {
  const workspace = accountWorkspace({
    user: administrator,
    path: '/admin/settings',
    middleware: 'admin',
  })
  /** 从最近验证的账号会话中提升 */
  workspace.handlers.postAdminAuthElevate = () => {
    workspace.sessions.admin = administrator
    return {}
  }
  const page = await interrupted(workspace, 'admin')

  try {
    assert.equal(page.verification.pending.value.reason, 'administrator')
    assert.equal(page.verification.pending.value.verified, true)
    assert.deepEqual(page.attempts, ['admin'])
    await page.verification.resume()
    assert.deepEqual(page.attempts, ['admin', 'admin'])
  } finally {
    page.close()
  }
})

test('cancelling an expired administrator session keeps the account signed in and recoverable', async () => {
  const workspace = accountWorkspace({
    user: administrator,
    path: '/admin/settings',
    middleware: 'admin',
  })
  /** 在没有第二个验证因素的情况下拒绝提升权限 */
  workspace.handlers.postAdminAuthElevate = () => {
    throw rejection(403)
  }
  const page = await interrupted(workspace, 'admin')

  try {
    page.prompt.state.cancel()
    await settle()
    assert.equal(workspace.globals.useAdmin().user.value, null)
    assert.equal(workspace.globals.useAccount().user.value.uid, 'administrator')

    await page.feedback.run(page.action, 'Saved')
    await settle()
    assert.equal(page.verification.pending.value.reason, 'administrator')
  } finally {
    page.close()
  }
})

test('a read interrupted by an ended session is repeated after sign-in and other failures stay errors', async () => {
  const workspace = accountWorkspace({ path: '/tokens' })
  const prompt = verificationPrompt(workspace)
  const verification = workspace.globals.useReauthentication()
  const scope = vue.effectScope()
  const query = scope.run(() => workspace.globals.useLatestQuery([]))
  /** 在账号会话有效时读取测试数据列表 */
  async function read() {
    if (!workspace.sessions.account) throw sessionEnded()
    return ['item']
  }

  try {
    // 读取操作上的续订请求是读取操作无法恢复的
    await query.load(async () => {
      throw renewalRequired()
    })
    assert.equal(query.error.value, 'Verify again')
    assert.equal(verification.pending.value, null)

    workspace.sessions.account = null
    await query.load(read)
    await settle()
    assert.equal(query.error.value, 'Sign in first')
    assert.equal(query.loading.value, false)
    assert.equal(verification.pending.value.reason, 'session')

    allowPasskey(workspace, { account: workspace.globals.useAccount().user.value })
    await prompt.state.verify(true)
    await verification.resume()
    assert.deepEqual(query.data.value, ['item'])
    assert.equal(query.error.value, '')
  } finally {
    scope.stop()
    prompt.close()
  }
})

test('a new read withdraws verified recovery and ignores an old session probe', async () => {
  const workspace = accountWorkspace({ path: '/tokens' })
  const verification = workspace.globals.useReauthentication()
  const scope = vue.effectScope()
  const query = scope.run(() => workspace.globals.useLatestQuery(''))
  const probe = deferred()
  const detach = verification.attach(() => probe.promise)
  let attempts = 0
  /** 在首次读取时请求会话恢复，并在重试时返回旧页面 */
  async function original() {
    if (!attempts++) throw sessionEnded()
    return 'old page'
  }

  try {
    const first = query.load(original)
    await settle()
    await query.load(async () => 'new page')
    probe.resolve('session')
    await first
    assert.equal(verification.pending.value, null)

    attempts = 0
    await query.load(original)
    const interrupted = verification.pending.value
    assert.equal(interrupted.reason, 'session')
    await verification.verified(interrupted)
    await query.load(async () => 'latest page')
    assert.equal(verification.pending.value, null)
    await verification.resume()
    await interrupted.resume()
    assert.equal(attempts, 1)
    assert.equal(query.data.value, 'latest page')
  } finally {
    detach()
    scope.stop()
  }
})

test('a second failure never replaces an operation that is waiting for verification', async () => {
  const workspace = accountWorkspace({ path: '/security' })
  const prompt = verificationPrompt(workspace)
  const verification = workspace.globals.useReauthentication()
  const first = actionFeedback(workspace)
  const second = actionFeedback(workspace)
  let resumed = 0

  try {
    await first.run(async () => {
      if (!resumed++) throw renewalRequired()
    })
    await second.run(async () => {
      throw renewalRequired()
    })
    assert.equal(second.error.value, 'Verify again')
    assert.equal(first.error.value, '')

    await verification.verified(verification.pending.value)
    await verification.resume()
    assert.equal(resumed, 2)
  } finally {
    first.close()
    second.close()
    prompt.close()
  }
})
