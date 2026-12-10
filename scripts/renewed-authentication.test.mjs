import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createRequire } from 'node:module'
import * as vue from 'vue'
import { loadSource } from './interaction-harness.mjs'
import {
  accountWorkspace,
  fixtureAccount,
  rejection,
  verificationPrompt,
} from './account-fixtures.mjs'

const require = createRequire(import.meta.url)
const ui = loadSource('layers/ui/app/composables/useInterfaceErrors.ts', {
  /** 提供共享故障的未翻译接口语言 */
  useLocale: () => ({
    /** 保留共享的失败翻译关键 */
    t: (value) => value,
  }),
})
const application = {}
const accountUser = vue.ref({ uid: 'current-account' })
const reauthentication = loadSource('layers/ui/app/composables/useReauthentication.ts', {
  ...vue,
  /** 提供拥有共享验证状态的应用程序 */
  useNuxtApp: () => application,
  /** 提供路由作为共享验证上下文 */
  useRoute: () => ({ path: '/profile' }),
  /** 提供可修改的已登录账号 */
  useState: () => accountUser,
})
const feedback = loadSource(
  'layers/ui/app/composables/useFeedback.ts',
  {
    ...vue,
    ...ui,
    ...reauthentication,
    /** 提供反馈的未翻译接口语言 */
    useLocale: () => ({
      /** 保留反馈翻译键 */
      t: (value) => value,
    }),
    /** 显示接口故障并隐藏意外的故障细节 */
    apiErrorMessage: (error) =>
      error instanceof ui.InterfaceError ? ui.interfaceErrorMessage(error) : 'unexpected failure',
  },
  ['useFeedback'],
)

/** 提供可控制的网络响应等待状态 */
function pending() {
  let resolve, reject
  const promise = new Promise((yes, no) => {
    resolve = yes
    reject = no
  })
  return { promise, resolve, reject }
}

test('renewed authentication preserves drafts and requires explicit resumption of the original action', async () => {
  const { ApiError, ErrApiRejected } = require('@cerunite/sdk/api')
  const verification = reauthentication.useReauthentication()
  const scope = vue.effectScope()
  const result = scope.run(() => feedback.useFeedback())
  const draft = vue.ref('edited display name')
  let attempts = 0

  try {
    await result.run(async () => {
      attempts++
      if (attempts === 1)
        throw new ApiError(ErrApiRejected, {
          status: 403,
          errorKey: 'reauthentication_required',
        })
      assert.equal(draft.value, 'edited display name')
    })
    assert.ok(verification.pending.value)
    assert.equal(result.error.value, '')

    verification.verified(verification.pending.value)
    assert.equal(attempts, 1)
    await verification.resume()
    assert.equal(attempts, 2)
    assert.equal(verification.pending.value, null)
  } finally {
    scope.stop()
  }
})

test('cancelled or disposed verification never repeats an operation', async () => {
  const { ApiError, ErrApiRejected } = require('@cerunite/sdk/api')
  const verification = reauthentication.useReauthentication()
  for (const dispose of [false, true]) {
    const scope = vue.effectScope()
    const result = scope.run(() => feedback.useFeedback())
    let attempts = 0
    await result.run(async () => {
      attempts++
      throw new ApiError(ErrApiRejected, { status: 403, errorKey: 'reauthentication_required' })
    })
    if (dispose) scope.stop()
    else verification.clear()
    await verification.resume()
    assert.equal(attempts, 1)
    assert.equal(verification.pending.value, null)
    scope.stop()
  }
})

test('verification refuses to resume after authenticating a different account', async () => {
  const workspace = accountWorkspace({ user: fixtureAccount({ uid: 'current-account' }) })
  const verification = workspace.globals.useReauthentication()
  const account = workspace.globals.useAccount()
  let resumed = false
  /** 使用他人的账号进行会话读取 */
  workspace.handlers.getAuthSession = () => ({
    user: fixtureAccount({ uid: 'different-account' }),
    csrf_token: 'changed-token',
  })
  const prompt = verificationPrompt(workspace)

  try {
    await verification.request(
      rejection(403, { errorKey: 'reauthentication_required' }),
      Symbol(),
      async () => {
        resumed = true
      },
    )
    prompt.state.proof.password.value = 'synthetic-password'
    await prompt.state.verify()
    assert.equal(verification.pending.value.verified, false)
    assert.match(prompt.state.error.value, /当前登录账号已改变/)
    assert.equal(prompt.state.proof.password.value, '')

    await verification.resume()
    assert.equal(resumed, false)
    assert.equal(account.user.value.uid, 'different-account')
  } finally {
    verification.clear()
    prompt.close()
  }
})

test('renewed authentication rejects account and route changes before explicit continuation', async () => {
  const { ApiError, ErrApiRejected } = require('@cerunite/sdk/api')
  const route = vue.reactive({
    path: '/admin/users/first',
    fullPath: '/admin/users/first?tab=security',
  })
  const app = {}
  const controller = loadSource('layers/ui/app/composables/useReauthentication.ts', {
    ...vue,
    /** 为应用程序提供独立的验证状态 */
    useNuxtApp: () => app,
    /** 读取可修改的管理路由 */
    useRoute: () => route,
    /** 提供可修改的已登录账号 */
    useState: () => accountUser,
  })

  const scope = vue.effectScope()
  const verification = scope.run(() => controller.useReauthentication())
  let resumed = 0
  const failure = new ApiError(ErrApiRejected, {
    status: 403,
    errorKey: 'reauthentication_required',
  })

  try {
    // 拒绝在登录账号变更后继续操作
    verification.request(failure, Symbol(), async () => {
      resumed++
    })
    verification.verified(verification.pending.value)
    accountUser.value = { uid: 'changed-after-verification' }
    await verification.resume()
    assert.equal(resumed, 0)
    assert.equal(verification.pending.value, null)

    // 在路由发生变化后拒绝继续
    accountUser.value = { uid: 'current-account' }
    verification.request(failure, Symbol(), async () => {
      resumed++
    })
    verification.verified(verification.pending.value)
    route.fullPath = '/admin/users/second?tab=security'
    assert.equal(verification.pending.value, null)
    await verification.resume()
    assert.equal(resumed, 0)
  } finally {
    accountUser.value = { uid: 'current-account' }
    scope.stop()
  }
})

test('a late authentication failure cannot reopen an operation after its component is disposed', async () => {
  const { ApiError, ErrApiRejected } = require('@cerunite/sdk/api')
  const scope = vue.effectScope()
  const result = scope.run(() => feedback.useFeedback())
  const response = pending()
  const running = result.run(() => response.promise)
  scope.stop()
  response.reject(
    new ApiError(ErrApiRejected, { status: 403, errorKey: 'reauthentication_required' }),
  )
  await running
  assert.equal(reauthentication.useReauthentication().pending.value, null)
})

test('an in-flight failure cannot acquire a different account when it opens recovery', async () => {
  const { ApiError, ErrApiRejected } = require('@cerunite/sdk/api')
  const verification = reauthentication.useReauthentication()
  const scope = vue.effectScope()
  const result = scope.run(() => feedback.useFeedback())
  const response = pending()
  try {
    accountUser.value = { uid: 'current-account' }
    const running = result.run(() => response.promise)
    accountUser.value = { uid: 'changed-before-response' }
    response.reject(
      new ApiError(ErrApiRejected, { status: 403, errorKey: 'reauthentication_required' }),
    )
    await running
    assert.equal(verification.pending.value, null)
    assert.ok(result.error.value)
  } finally {
    accountUser.value = { uid: 'current-account' }
    scope.stop()
  }
})

test('cancelling passkey-only recovery never reports completed verification', async () => {
  const { ApiError, ErrApiRejected } = require('@cerunite/sdk/api')
  const scope = vue.effectScope()
  const result = scope.run(() => feedback.useFeedback())
  const verification = reauthentication.useReauthentication()
  try {
    await result.run(async () => {
      throw new ApiError(ErrApiRejected, {
        status: 403,
        errorKey: 'passkey_reauthentication_required',
      })
    }, 'Verified')
    assert.equal(result.success.value, '')
    verification.clear()
    await verification.resume()
    assert.equal(result.success.value, '')
    assert.equal(verification.pending.value, null)
  } finally {
    scope.stop()
  }
})
