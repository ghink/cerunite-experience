import assert from 'node:assert/strict'
import { test } from 'node:test'
import { effectScope, ref } from 'vue'
import {
  accountWorkspace,
  fixtureAccount,
  operations,
  recordFocus,
  rejection,
  renewalRequired,
  settle,
  verificationPrompt,
} from './account-fixtures.mjs'
import { deferred } from './shell-fixtures.mjs'

const withoutPassword = { has_password: false }

/** 打开中断操作的验证提示，并统计其重复次数 */
async function interrupted(workspace) {
  const prompt = verificationPrompt(workspace)
  const verification = workspace.globals.useReauthentication()
  const resumed = []
  await verification.request(renewalRequired(), Symbol('action'), async () => {
    resumed.push('action')
  })
  await settle()
  return { prompt, verification, resumed, proof: prompt.state.proof }
}

/** 确认代码交付，并联系接收者 */
function deliverCodes(workspace) {
  /** 向请求的联系人发起质询 */
  function issue(input) {
    return { challenge_id: 'contact-challenge', channel: input.body.channel || 'email' }
  }
  workspace.handlers.postAuthReauthCode = issue
  workspace.handlers.postAdminAuthReauthCode = issue
}

test('an account without a password confirms its identity with a code sent to its own contact', async () => {
  const workspace = accountWorkspace({ user: fixtureAccount(withoutPassword) })
  deliverCodes(workspace)
  const { prompt, verification, resumed, proof } = await interrupted(workspace)
  const focused = []
  recordFocus(proof.codeInput, focused, 'code')
  recordFocus(prompt.state.resumeControl, focused, 'resume')

  try {
    assert.equal(prompt.element.open, true)
    assert.equal(proof.withoutPassword.value, true)
    assert.equal(proof.channel.value, 'email')

    // 提供代码，启动重新发送延迟，并将焦点移动到代码字段
    await prompt.state.sendCode()
    assert.deepEqual(workspace.calls.at(-1), {
      scope: 'account',
      operation: 'postAuthReauthCode',
      body: { channel: 'email' },
      params: undefined,
    })
    assert.equal(proof.challenge.value, 'contact-challenge')
    assert.equal(proof.notice.value, '验证码已发送到你的邮箱，请查收。')
    assert.equal(proof.wait.value, 60)
    assert.deepEqual(focused, ['code'])

    // 提交无密码的联系人代码
    proof.contactCode.value = '246810'
    await prompt.state.verify()
    const submitted = workspace.calls.find((entry) => entry.operation === 'postAuthReauth')
    assert.deepEqual(submitted.body, {
      challenge_id: 'contact-challenge',
      contact_code: '246810',
    })
    assert.equal(verification.pending.value.verified, true)
    assert.equal(proof.contactCode.value, '')
    assert.equal(proof.challenge.value, '')
    assert.deepEqual(focused, ['code', 'resume'])

    assert.deepEqual(resumed, [])
    await verification.resume()
    assert.deepEqual(resumed, ['action'])
  } finally {
    prompt.close()
  }
})

test('the second factor accompanies the contact code and a rejected attempt keeps the delivered challenge', async () => {
  const user = fixtureAccount({ ...withoutPassword, totp_enabled: true, phone: '+8613800000000' })
  const workspace = accountWorkspace({ user })
  deliverCodes(workspace)
  /** 拒绝第一次验证尝试 */
  workspace.handlers.postAuthReauth = () => {
    throw rejection(400, { publicMessage: 'Verification failed' })
  }
  const { prompt, verification, proof } = await interrupted(workspace)

  try {
    assert.deepEqual(proof.channels.value, ['email', 'phone'])
    proof.channel.value = 'phone'
    await prompt.state.sendCode()
    assert.deepEqual(workspace.calls.at(-1).body, { channel: 'phone' })
    assert.equal(proof.notice.value, '验证码已发送到你的手机，请查收。')

    proof.contactCode.value = '135790'
    proof.factorCode.value = '654321'
    await prompt.state.verify()
    assert.deepEqual(workspace.calls.at(-1).body, {
      challenge_id: 'contact-challenge',
      contact_code: '135790',
      code: '654321',
    })
    assert.equal(prompt.state.error.value, 'Verification failed')
    assert.equal(verification.pending.value.verified, false)
    assert.equal(proof.contactCode.value, '')
    assert.equal(proof.factorCode.value, '')
    assert.equal(proof.challenge.value, 'contact-challenge')

    // 选择另一个联系人将撤回发送给第一个人的质询
    proof.channel.value = 'email'
    assert.equal(proof.challenge.value, '')
    assert.equal(proof.notice.value, '')
  } finally {
    verification.clear()
    prompt.close()
  }
})

test('a rate-limited code delivery starts the server countdown and explains the delay', async () => {
  const workspace = accountWorkspace({ user: fixtureAccount(withoutPassword) })
  /** 在重试延迟后拒绝投递 */
  workspace.handlers.postAuthReauthCode = () => {
    throw rejection(429, { retryAfter: 125, publicMessage: 'Wait before requesting another code' })
  }
  const { prompt, verification, proof } = await interrupted(workspace)
  const focused = []
  recordFocus(proof.sendControl, focused, 'send')

  try {
    await prompt.state.sendCode()
    assert.equal(proof.wait.value, 125)
    assert.equal(proof.challenge.value, '')
    assert.equal(prompt.state.error.value, 'Wait before requesting another code')
    assert.deepEqual(focused, ['send'])

    workspace.advance(65)
    assert.equal(proof.wait.value, 60)
    workspace.advance(60)
    assert.equal(proof.wait.value, 0)
  } finally {
    verification.clear()
    prompt.close()
  }
})

test('an account with a password is asked for the password and its second factor only', async () => {
  const workspace = accountWorkspace({ user: fixtureAccount({ totp_enabled: true }) })
  const { prompt, verification, proof } = await interrupted(workspace)

  try {
    assert.equal(proof.withoutPassword.value, false)
    proof.password.value = 'synthetic-password'
    proof.factorCode.value = '123456'
    await prompt.state.verify()
    const submitted = workspace.calls.find((entry) => entry.operation === 'postAuthReauth')
    assert.deepEqual(submitted.body, { password: 'synthetic-password', code: '123456' })
    assert.ok(!operations(workspace).includes('postAuthReauthCode'))
    assert.equal(verification.pending.value.verified, true)
    assert.equal(proof.password.value, '')
  } finally {
    verification.clear()
    prompt.close()
  }
})

test('the server answer for an account without a password switches the form to contact confirmation', async () => {
  const workspace = accountWorkspace({ user: fixtureAccount({ has_password: undefined }) })
  /** 请求通过提交的密码来确认联系信息 */
  workspace.handlers.postAuthReauth = () => {
    throw rejection(403, {
      errorKey: 'contact_reauthentication_required',
      publicMessage: 'Confirm a code sent to your contact',
    })
  }
  const { prompt, verification, proof } = await interrupted(workspace)
  const focused = []
  recordFocus(proof.sendControl, focused, 'send')

  try {
    assert.equal(proof.withoutPassword.value, false)
    proof.password.value = 'not-a-password'
    await prompt.state.verify()
    assert.equal(proof.withoutPassword.value, true)
    assert.equal(prompt.state.error.value, 'Confirm a code sent to your contact')
    assert.deepEqual(focused, ['send'])
  } finally {
    verification.clear()
    prompt.close()
  }
})

test('the shared dialogue sends and confirms a code in the administrator scope', async () => {
  const user = fixtureAccount({ ...withoutPassword, uid: 'administrator', admin: true })
  const workspace = accountWorkspace({ user, path: '/admin/settings', middleware: 'admin' })
  deliverCodes(workspace)
  const { prompt, proof, verification, resumed } = await interrupted(workspace)
  const focused = []
  recordFocus(proof.codeInput, focused, 'code')
  const account = workspace.globals.useAccount()
  const administrator = workspace.globals.useAdmin()
  await account.refresh()
  await administrator.refresh()
  const read = workspace.handlers.getAdminAuthSession
  /** 验证在单独的会话检查之前，响应凭证是否已存储 */
  workspace.handlers.getAdminAuthSession = () => {
    assert.equal(administrator.csrf.value, 'admin-token-renewed')
    assert.equal(account.csrf.value, 'account-token')
    return read()
  }

  try {
    await prompt.state.sendCode()
    assert.deepEqual(workspace.calls.at(-1), {
      scope: 'admin',
      operation: 'postAdminAuthReauthCode',
      body: { channel: 'email' },
      params: undefined,
    })
    assert.deepEqual(focused, ['code'])

    proof.contactCode.value = '112233'
    await prompt.state.verify()
    const submitted = workspace.calls.find(({ operation }) => operation === 'postAdminAuthReauth')
    assert.deepEqual(submitted, {
      scope: 'admin',
      operation: 'postAdminAuthReauth',
      body: { challenge_id: 'contact-challenge', contact_code: '112233' },
      params: undefined,
    })
    assert.equal(proof.challenge.value, '')
    assert.equal(verification.pending.value.verified, true)
    await verification.resume()
    assert.deepEqual(resumed, ['action'])
  } finally {
    prompt.close()
  }
})

test('renewal replaces only the proof of the session captured before the request', async () => {
  const workspace = accountWorkspace({ user: fixtureAccount({ admin: true }) })
  const account = workspace.globals.useAccount()
  const administrator = workspace.globals.useAdmin()
  await account.refresh()
  await administrator.refresh()
  const response = deferred()
  /** 控制管理员续订响应何时到达 */
  workspace.handlers.postAdminAuthReauth = () => response.promise
  const audience = ref('admin')
  const scope = effectScope()
  const proof = scope.run(() => workspace.globals.useReauthenticationProof(() => audience.value))

  try {
    proof.password.value = 'synthetic-password'
    const submitted = proof.submit()
    audience.value = 'account'
    response.resolve({ ok: true, csrf_token: 'rotated-admin-proof' })

    assert.equal(await submitted, true)
    assert.deepEqual(operations(workspace).slice(-1), ['postAdminAuthReauth'])
    assert.equal(administrator.csrf.value, 'rotated-admin-proof')
    assert.equal(account.csrf.value, 'account-token')
  } finally {
    scope.stop()
  }
})

test('late renewal cannot change a later session or a disposed verification form', async () => {
  for (const disposition of ['different-user', 'changed-proof', 'disposed']) {
    const workspace = accountWorkspace()
    const account = workspace.globals.useAccount()
    await account.refresh()
    const response = deferred()
    /** 在原始上下文消失之前，暂缓返回验证响应 */
    workspace.handlers.postAuthReauth = () => response.promise
    const scope = effectScope()
    const proof = scope.run(() => workspace.globals.useReauthenticationProof(() => 'account'))

    try {
      proof.password.value = 'synthetic-password'
      const submitted = proof.submit()
      if (disposition === 'different-user') account.user.value = fixtureAccount({ uid: 'other' })
      if (disposition === 'changed-proof') account.csrf.value = 'newer-account-token'
      if (disposition === 'disposed') scope.stop()
      const preserved = account.csrf.value
      response.resolve({ ok: true, csrf_token: 'late-account-token' })
      assert.equal(await submitted, false, disposition)
      assert.equal(account.csrf.value, preserved, disposition)
    } finally {
      scope.stop()
    }
  }
})

test('the verification fields offer only what the account has', async () => {
  const fields = 'layers/ui/app/components/ReauthenticationFields.vue'
  /** 渲染具有给定差异的账号字段 */
  async function render(changes) {
    const workspace = accountWorkspace({ user: fixtureAccount(changes) })
    const proof = workspace.globals.useReauthenticationProof(() => 'account')
    return workspace.render(fields, { proof })
  }

  const withPassword = await render({ totp_enabled: true })
  assert.match(withPassword, /autocomplete="current-password"/)
  assert.match(withPassword, /动态验证码 \/ 恢复码/)
  assert.doesNotMatch(withPassword, /发送验证码/)

  const contactOnly = await render(withoutPassword)
  assert.doesNotMatch(contactOnly, /current-password/)
  assert.match(contactOnly, /向我的邮箱发送验证码/)
  assert.match(contactOnly, /验证码将发送到 person@example\.test/)
  assert.doesNotMatch(contactOnly, /动态验证码 \/ 恢复码/)

  const bothContacts = await render({ ...withoutPassword, phone: '+8613800000000' })
  assert.match(bothContacts, /<fieldset/)
  assert.match(bothContacts, /type="radio"/)

  const noContact = await render({ ...withoutPassword, email: null })
  assert.match(noContact, /role="alert"/)
  assert.doesNotMatch(noContact, /发送验证码/)
})

test('an account without a password sets its first password without a current password', async () => {
  const workspace = accountWorkspace({ user: fixtureAccount(withoutPassword) })
  const form = workspace.mount('apps/account/app/components/SecurityPassword.vue')

  try {
    assert.equal(form.state.hasPassword.value, false)
    form.state.password.value = 'a-new-long-password'
    form.state.confirmPassword.value = 'a-new-long-password'
    await form.state.changePassword()
    const submitted = workspace.calls.find((entry) => entry.operation === 'postAccountPassword')
    assert.deepEqual(submitted.body, { password: 'a-new-long-password' })
    assert.deepEqual(workspace.notices, [
      { kind: 'success', message: '密码已设置。所有设备已退出，请重新登录。' },
    ])

    const markup = await workspace.render('apps/account/app/components/SecurityPassword.vue')
    assert.match(markup, /autocomplete="new-password"/)
  } finally {
    form.close()
  }
})

test('the password form asks for the current password only when the account has one', async () => {
  const source = 'apps/account/app/components/SecurityPassword.vue'
  const setting = await accountWorkspace({ user: fixtureAccount(withoutPassword) }).render(source)
  assert.doesNotMatch(setting, /current-password/)
  assert.match(setting, /此账号还没有设置密码/)
  assert.match(setting, /设置密码后，所有设备/)

  const changing = accountWorkspace()
  const markup = await changing.render(source)
  assert.match(markup, /autocomplete="current-password"/)
  assert.match(markup, /更新密码后，所有设备/)

  const form = changing.mount(source)
  try {
    form.state.currentPassword.value = 'the-old-password'
    form.state.password.value = 'a-new-long-password'
    form.state.confirmPassword.value = 'a-new-long-password'
    await form.state.changePassword()
    const submitted = changing.calls.find((entry) => entry.operation === 'postAccountPassword')
    assert.deepEqual(submitted.body, {
      current_password: 'the-old-password',
      password: 'a-new-long-password',
    })
  } finally {
    form.close()
  }
})
