import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import { rejection, settle } from './account-fixtures.mjs'
import { authenticationWorkspace } from './authentication-fixtures.mjs'

const require = createRequire(import.meta.url)
const { createRouter, createMemoryHistory } = require('vue-router')
const source = 'apps/account/app/components/EmailLinkConfirmation.vue'
const request = 'a'.repeat(43)

/** 描述了被检查链接的作用 */
function linkInfo(purpose, pending = '') {
  return { purpose, email: 'person@example.test', expires_at: '', request_id: pending }
}

/** 为链接地址挂载确认页面，并收集其卸载钩子 */
function linkPage(workspace, hash = '#token=link-secret') {
  const hooks = []
  Object.assign(workspace.route, { path: '/link', fullPath: `/link${hash}`, hash })
  const page = workspace.page(
    source,
    {},
    {
      /** 捕获页面在卸载前运行的每个钩子 */
      onBeforeUnmount: (hook) => hooks.push(hook),
    },
  )
  return { ...page, hooks }
}

/** 读取已挂载页面的链接，并根据其目的完成检查 */
async function inspected(workspace, page, info) {
  const inspecting = page.state.inspect()
  await settle()
  workspace.calls.at(-1).resolve(info)
  await inspecting
}

/** 确认已挂载页面的链接，并响应确认请求 */
async function confirmed(workspace, page, result) {
  const confirming = page.state.submit()
  await settle()
  workspace.calls.at(-1).resolve(result)
  await confirming
}

test('the link secret leaves the address and its history entry before the link is read', async () => {
  const routes = ['/link', '/login'].map((path) => ({ path, component: {} }))
  const router = createRouter({ history: createMemoryHistory(), routes })
  await router.push('/link#token=link-secret')
  const workspace = authenticationWorkspace()
  const page = workspace.page(
    source,
    {},
    {
      /** 读取当前真实路由器的位置 */
      useRoute: () => router.currentRoute.value,
      /** 以请求的历史模式遍历真实路由器 */
      navigateTo: (location, mode) =>
        mode?.replace ? router.replace(location) : router.push(location),
    },
  )

  try {
    const firstRead = page.state.inspect()
    await settle()
    workspace.calls[0].reject(new Error('delivery unavailable'))
    await assert.rejects(firstRead)
    assert.equal(router.currentRoute.value.fullPath, '/link')

    // 在地址中已移除秘密信息的情况下进行重试检查
    await inspected(workspace, page, linkInfo('login'))
    assert.equal(workspace.calls.length, 2)
    assert.equal(workspace.calls[1].operation, 'postAuthLinkInspect')
    assert.deepEqual(workspace.calls[1].body, { token: 'link-secret' })
    assert.equal(router.currentRoute.value.fullPath, '/link')
    assert.equal(page.state.info.value.purpose, 'login')

    // 离开又回到历史中，永远无法恢复秘密
    await router.push('/login')
    const returned = new Promise((resolve) => router.afterEach(resolve))
    router.back()
    await returned
    assert.equal(router.currentRoute.value.fullPath, '/link')
  } finally {
    page.close()
  }
})

test('an unusable invitation offers sign-in recovery and clears its spent credentials', async () => {
  const workspace = authenticationWorkspace()
  const page = linkPage(workspace)
  const { state } = page
  try {
    await inspected(workspace, page, linkInfo('invite'))
    state.password.value = state.confirmation.value = 'synthetic-password'
    const completing = state.submit()
    await settle()
    workspace.calls.at(-1).reject(rejection(400, { errorCode: 'authentication_verification' }))
    await completing
    assert.equal(state.unavailable.value, true)
    assert.equal(state.info.value.purpose, 'invite')
    assert.equal(state.password.value, '')
    assert.equal(state.token.value, '')
    await state.submit()
    assert.equal(workspace.calls.length, 2)
  } finally {
    page.close()
  }
})

test('a rejected reset checks the link before keeping the form for a corrected factor', async () => {
  for (const expired of [false, true]) {
    const workspace = authenticationWorkspace()
    const page = linkPage(workspace)
    try {
      await inspected(workspace, page, linkInfo('reset', request))
      const { state } = page
      state.password.value = state.confirmation.value = 'synthetic-password'
      state.mfa.value = '123456'
      const submit = state.submit()
      await settle()
      const denied = rejection(400, { errorCode: 'authentication_verification' })
      workspace.calls.at(-1).reject(denied)
      await settle()

      const check = workspace.calls.at(-1)
      assert.equal(check.operation, 'postAuthLinkInspect')
      if (expired) check.reject(denied)
      else check.resolve(linkInfo('reset', request))
      await submit
      assert.equal(state.unavailable.value, expired)
      assert.equal(state.token.value === '', expired)
      assert.equal(state.password.value === '', expired)
      assert.equal(state.mfa.value === '', expired)
    } finally {
      page.close()
    }
  }
})

test('an address without a link secret is refused before anything is requested', async () => {
  const workspace = authenticationWorkspace()
  const page = linkPage(workspace, '')
  try {
    await assert.rejects(page.state.inspect(), (failure) => failure.code === 'link_token_missing')
    assert.deepEqual(workspace.calls, [])
    assert.deepEqual(workspace.navigation, [])
    assert.equal(page.state.info.value, null)
  } finally {
    page.close()
  }
})

test('a reset link replaces the password and returns to sign-in with the pending request', async () => {
  for (const pending of [request, `device.${request}`]) {
    const workspace = authenticationWorkspace()
    const page = linkPage(workspace)
    try {
      const state = page.state
      await inspected(workspace, page, linkInfo('reset', pending))
      const cleaned = { location: { path: '/link' }, options: { replace: true } }
      assert.deepEqual(workspace.navigation, [cleaned])

      // 两次输入的密码不一致时拒绝提交，链接可继续使用
      state.password.value = 'synthetic-password'
      state.confirmation.value = 'another-password'
      await state.submit()
      assert.equal(workspace.calls.length, 1)
      assert.equal(state.error.value, '两次输入的密码不一致。')

      state.confirmation.value = 'synthetic-password'
      state.mfa.value = '123456'
      await confirmed(workspace, page, { password_reset: true })
      assert.equal(workspace.calls[1].operation, 'postAuthLinkComplete')
      assert.deepEqual(workspace.calls[1].body, {
        token: 'link-secret',
        password: 'synthetic-password',
        mfa_code: '123456',
      })
      assert.equal(state.token.value, '')
      assert.equal(state.password.value, '')
      assert.equal(state.mfa.value, '')
      assert.equal(workspace.refreshes, 0)
      const location = { path: '/login', query: { request: pending, updated: '1' } }
      assert.deepEqual(workspace.navigation.at(-1), { location })
    } finally {
      page.close()
    }
  }
})

test('a sign-in link opens the pending authorisation once its session exists', async () => {
  const workspace = authenticationWorkspace()
  const page = linkPage(workspace)
  try {
    await inspected(workspace, page, linkInfo('login', request))
    await confirmed(workspace, page, { user: {} })
    assert.equal(workspace.refreshes, 1)
    const location = { path: '/authorize', query: { request } }
    assert.deepEqual(workspace.navigation.at(-1), { location, options: { replace: true } })
    assert.equal(page.state.error.value, '')
  } finally {
    page.close()
  }
})

test('a confirmed link can retry the session check without spending the link again', async () => {
  let session = null
  const workspace = authenticationWorkspace({
    /** 在页面再次检查时读取会话信息 */
    session: () => session,
  })
  const page = linkPage(workspace)
  try {
    await inspected(workspace, page, linkInfo('invite'))
    page.state.password.value = page.state.confirmation.value = 'synthetic-password'
    await confirmed(workspace, page, { user: {} })
    assert.equal(page.state.error.value, '登录状态未建立，请检查浏览器是否允许账号站点的 Cookie。')
    assert.equal(workspace.navigation.length, 1)

    // 在浏览器接收到会话后，重试该会话的读取操作
    session = { user: {} }
    await page.state.submit()
    assert.equal(workspace.refreshes, 2)
    assert.equal(workspace.calls.length, 2)
    assert.equal(page.state.error.value, '')
    assert.equal(workspace.navigation.at(-1).location, '/')
  } finally {
    page.close()
  }
})

test('a link that needs a second step retries the session read after accepting the code', async () => {
  let session = null
  const workspace = authenticationWorkspace({
    /** 读取完成二次验证后的会话信息 */
    session: () => session,
  })
  const page = linkPage(workspace)
  try {
    const state = page.state
    await inspected(workspace, page, linkInfo('login', request))
    await confirmed(workspace, page, { mfa_required: true, challenge_id: 'second-step' })
    assert.equal(state.mfaChallenge.value, 'second-step')
    assert.equal(state.token.value, '')
    assert.equal(workspace.refreshes, 0)

    // 通过登录表单中的步骤验证第二个验证因素
    const props = { challengeId: state.mfaChallenge.value, complete: state.completeSecondFactor }
    const step = workspace.step('SecondFactorStep', {}, props)
    step.state.code.value = '123456'
    const verifying = step.state.submit()
    await settle()
    assert.equal(workspace.calls[2].operation, 'postAuthMfa')
    assert.deepEqual(workspace.calls[2].body, { challenge_id: 'second-step', code: '123456' })
    workspace.calls[2].resolve({ user: {} })
    await verifying
    step.close()

    assert.equal(workspace.refreshes, 1)
    assert.equal(state.mfaChallenge.value, '')
    assert.equal(state.error.value, '登录状态未建立，请检查浏览器是否允许账号站点的 Cookie。')
    session = { user: {} }
    await state.submit()
    assert.equal(workspace.refreshes, 2)
    assert.equal(workspace.calls.length, 3)
    const location = { path: '/authorize', query: { request } }
    assert.deepEqual(workspace.navigation.at(-1), { location, options: { replace: true } })
  } finally {
    page.close()
  }
})

test('abandoning the second step returns to sign-in with the pending request', async () => {
  const workspace = authenticationWorkspace()
  const page = linkPage(workspace)
  try {
    await inspected(workspace, page, linkInfo('login', request))
    await confirmed(workspace, page, { mfa_required: true, challenge_id: 'second-step' })
    await page.state.restart()
    assert.equal(page.state.mfaChallenge.value, '')
    const location = { path: '/login', query: { request } }
    assert.deepEqual(workspace.navigation.at(-1), { location })
  } finally {
    page.close()
  }
})

test('a rejected confirmation keeps the entries and leaving the page clears them', async () => {
  const workspace = authenticationWorkspace()
  const page = linkPage(workspace)
  try {
    const state = page.state
    await inspected(workspace, page, linkInfo('invite'))
    state.password.value = state.confirmation.value = 'synthetic-password'
    const confirming = state.submit()
    await settle()
    workspace.calls[1].reject(Object.assign(new Error('rejected'), { publicMessage: 'Too weak' }))
    await confirming
    assert.equal(state.error.value, 'Too weak')
    assert.equal(state.token.value, 'link-secret')
    assert.equal(state.password.value, 'synthetic-password')

    for (const hook of page.hooks) hook()
    assert.equal(state.token.value, '')
    assert.equal(state.password.value, '')
    assert.equal(state.confirmation.value, '')
  } finally {
    page.close()
  }
})
