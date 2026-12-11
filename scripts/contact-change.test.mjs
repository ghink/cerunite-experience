import assert from 'node:assert/strict'
import { test } from 'node:test'
import { accountWorkspace } from './account-fixtures.mjs'

/** 提供可控制的网络响应等待状态 */
function pending() {
  let resolve, reject
  const promise = new Promise((yes, no) => {
    resolve = yes
    reject = no
  })
  return { promise, resolve, reject }
}

test('contact edits invalidate pending deliveries and only the current identifier can be saved', async () => {
  const requests = []
  const workspace = accountWorkspace({ path: '/' })
  /** 记录每个联系人请求以便进行受控完成 */
  function record(input) {
    const task = pending()
    requests.push({ body: input.body, ...task })
    return task.promise
  }
  workspace.handlers.postAccountContactCode = record
  workspace.handlers.postAccountContact = record
  const component = workspace.mount('apps/account/app/components/AccountContacts.vue')

  try {
    const state = component.state
    state.edit('email')
    state.identifier.value = 'first@example.test'
    const first = state.sendContact()
    state.code.value = 'old-code'
    state.identifier.value = 'second@example.test'
    requests[0].resolve({ challenge_id: 'first-challenge' })
    await first
    assert.equal(state.challenge.value, '')
    assert.equal(state.code.value, '')
    assert.equal(state.success.value, '')

    const second = state.sendContact()
    requests[1].resolve({ challenge_id: 'second-challenge' })
    await second
    assert.equal(state.resend.remaining.value, 60)
    await state.sendContact()
    assert.equal(requests.length, 2)
    state.code.value = 'current-code'

    // 当替换投递被拒绝时，保留原始凭证
    workspace.advance(61)
    const resend = state.sendContact()
    requests[2].reject(Object.assign(new Error('delivery unavailable'), { status: 429 }))
    await resend
    assert.equal(state.challenge.value, 'second-challenge')
    assert.equal(state.code.value, 'current-code')

    const saved = state.saveContact()
    assert.deepEqual(requests[3].body, {
      challenge_id: 'second-challenge',
      code: 'current-code',
    })
    requests[3].resolve({ ok: true })
    await saved
  } finally {
    component.close()
  }
})
