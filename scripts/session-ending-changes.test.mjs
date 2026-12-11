import assert from 'node:assert/strict'
import { test } from 'node:test'
import { accountWorkspace, fixtureAccount, operations, rejection } from './account-fixtures.mjs'

const components = 'apps/account/app/components/'
const request = 'a'.repeat(43)

/** 记录每次工作空间导航时已发布的通知 */
function noticesAtNavigation(workspace) {
  const seen = []
  workspace.control.observe = () => seen.push(workspace.notices.map((notice) => notice.message))
  return seen
}

/** 读取工作区的存储账号会话状态 */
function storedSession(workspace) {
  const account = workspace.globals.useAccount()
  return { user: account.user.value, csrf: account.csrf.value }
}

test('a password change announces the sign-out before opening sign-in with a return address', async () => {
  const workspace = accountWorkspace()
  const seen = noticesAtNavigation(workspace)
  workspace.globals.useAccount().csrf.value = 'account-token'
  const form = workspace.mount(components + 'SecurityPassword.vue', { request })
  const message = '密码已更新。所有设备已退出，请使用新密码重新登录。'

  try {
    form.state.currentPassword.value = 'the-old-password'
    form.state.password.value = 'a-new-long-password'
    form.state.confirmPassword.value = 'a-new-long-password'
    await form.state.changePassword()

    assert.deepEqual(workspace.notices, [{ kind: 'success', message }])
    assert.deepEqual(seen, [[message]])
    assert.deepEqual(workspace.navigation, [
      { path: '/login', query: { request, next: '/security' } },
    ])
    assert.deepEqual(storedSession(workspace), { user: null, csrf: '' })
    assert.equal(form.state.currentPassword.value, '')
    assert.equal(form.state.password.value, '')
    assert.equal(form.state.confirmPassword.value, '')
  } finally {
    form.close()
  }
})

test('a rejected password change stays on the page and moves focus to the field to correct', async () => {
  const workspace = accountWorkspace()
  const form = workspace.mount(components + 'SecurityPassword.vue')
  const focused = []
  for (const name of ['currentInput', 'passwordInput', 'confirmInput'])
    form.state[name].value = {
      /** 记录关注指定的密码字段 */
      focus: () => focused.push(name),
    }

  try {
    form.state.currentPassword.value = 'the-old-password'
    form.state.password.value = 'a-new-long-password'
    form.state.confirmPassword.value = 'a-different-password'
    await form.state.changePassword()
    assert.equal(form.state.error.value, '两次输入的密码不一致。')
    assert.equal(form.state.invalid.value, 'confirmation')
    assert.deepEqual(focused, ['confirmInput'])
    assert.deepEqual(operations(workspace), [])
    assert.deepEqual(workspace.navigation, [])
    assert.deepEqual(workspace.notices, [])
    assert.equal(storedSession(workspace).user.uid, 'fixture-account')
    form.state.confirmPassword.value = 'a-new-long-password'
    assert.equal(form.state.invalid.value, undefined)
    assert.equal(form.state.error.value, '')
  } finally {
    form.close()
  }
})

test('the server’s current password error is associated with the current password field', async () => {
  const workspace = accountWorkspace({
    handlers: {
      /** 使用公共错误代码拒绝提供的当前密码 */
      postAccountPassword: () => {
        throw rejection(400, {
          errorCode: 'verification_expired',
          publicMessage: 'Verification failed',
        })
      },
    },
  })
  const { state, close } = workspace.mount(components + 'SecurityPassword.vue')
  let focused = false

  state.currentInput.value = {
    /** 记录当前密码 */
    focus: () => (focused = true),
  }
  try {
    state.currentPassword.value = 'incorrect-current-password'
    state.password.value = state.confirmPassword.value = 'a-new-long-password'
    await state.changePassword()
    assert.equal(state.invalid.value, 'current_password')
    assert.equal(state.error.value, 'Verification failed')
    assert.equal(focused, true)
    assert.deepEqual(workspace.notices, [])
  } finally {
    close()
  }
})

test('a contact change announces the sign-out and returns to the overview after sign-in', async () => {
  const workspace = accountWorkspace({ path: '/' })
  const seen = noticesAtNavigation(workspace)
  workspace.handlers.postAccountContactCode = () => ({ challenge_id: 'contact-challenge' })
  const page = workspace.mount('apps/account/app/components/AccountContacts.vue')
  const message = '联系方式已更新。所有设备已退出，请重新登录。'

  try {
    page.state.edit('email')
    page.state.identifier.value = 'new@example.test'
    await page.state.sendContact()
    assert.equal(page.state.contactNotice.value, '验证码已发送到 new@example.test，请查收。')
    assert.equal(page.state.success.value, '')

    page.state.code.value = '246810'
    await page.state.saveContact()
    assert.deepEqual(workspace.calls.at(-1).body, {
      challenge_id: 'contact-challenge',
      code: '246810',
    })
    assert.deepEqual(seen, [[message]])
    assert.deepEqual(workspace.navigation, [{ path: '/login', query: { next: '/' } }])
    assert.deepEqual(storedSession(workspace), { user: null, csrf: '' })
  } finally {
    page.close()
  }
})

test('the contact notice names a complete phone number and is withdrawn when the address changes', async () => {
  const workspace = accountWorkspace({ path: '/' })
  workspace.handlers.postAccountContactCode = () => ({ challenge_id: 'contact-challenge' })
  const page = workspace.mount('apps/account/app/components/AccountContacts.vue')

  try {
    page.state.edit('sms')
    page.state.identifier.value = '+8613800000000'
    await page.state.sendContact()
    assert.deepEqual(workspace.calls.at(-1).body, { identifier: '+8613800000000' })
    assert.equal(page.state.contactNotice.value, '验证码已发送到 +8613800000000，请查收。')

    page.state.identifier.value = '+8613800000001'
    assert.equal(page.state.challenge.value, '')
    assert.equal(page.state.contactNotice.value, '')
  } finally {
    page.close()
  }
})

test('disabling two-step verification announces the sign-out and keeps the pending request', async () => {
  const workspace = accountWorkspace({ user: fixtureAccount({ totp_enabled: true }) })
  const seen = noticesAtNavigation(workspace)
  const form = workspace.mount(components + 'TotpDisable.vue', { request })
  const message = '二步验证已关闭。所有设备已退出，请重新登录。'

  try {
    await form.state.show()
    form.state.code.value = '123456'
    await form.state.disable()
    assert.deepEqual(workspace.calls.at(-1).body, { code: '123456' })
    assert.deepEqual(seen, [[message]])
    assert.deepEqual(workspace.navigation, [
      { path: '/login', query: { request, next: '/security' } },
    ])
    assert.deepEqual(storedSession(workspace), { user: null, csrf: '' })
  } finally {
    form.close()
  }
})

test('the stored session is cleared even when leaving the page is declined', async () => {
  const workspace = accountWorkspace()
  workspace.control.blocked = true
  const form = workspace.mount(components + 'SecurityPassword.vue')

  try {
    form.state.currentPassword.value = 'the-old-password'
    form.state.password.value = 'a-new-long-password'
    form.state.confirmPassword.value = 'a-new-long-password'
    await form.state.changePassword()
    assert.equal(workspace.route.path, '/security')
    assert.equal(workspace.notices.length, 1)
    assert.deepEqual(storedSession(workspace), { user: null, csrf: '' })
  } finally {
    form.close()
  }
})

test('the password form states the consequence beside its submit control', async () => {
  const markup = await accountWorkspace().render(components + 'SecurityPassword.vue')
  const notice = 'security-password-consequence'
  assert.match(markup, /所有设备（包括当前设备）都会退出登录，个人访问令牌会被撤销/)
  assert.match(markup, new RegExp(`<p id="${notice}"`))
  assert.match(markup, new RegExp(`<button[^>]*="${notice}"`))
})
