import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loadSource } from './interaction-harness.mjs'
import {
  accountWorkspace,
  allowPasskey,
  fixtureAccount,
  operations,
  passkeyBrowser,
  rejection,
} from './account-fixtures.mjs'
import { useLocale } from './shell-fixtures.mjs'

const failures = loadSource('layers/ui/app/composables/useInterfaceErrors.ts', { useLocale })
const administrator = fixtureAccount({ uid: 'administrator', admin: true, totp_enabled: true })
const challenge = {
  challenge_id: 'passkey-challenge',
  public_key: { rpId: 'accounts.example', allowCredentials: [] },
}
const unavailable = '此浏览器或设备暂时无法使用通行密钥，请改用其他方式。'

/** 在服务不可用时，拒绝读取操作 */
function refusedRead() {
  return rejection(503, { publicMessage: 'Unavailable' })
}

/** 构建浏览器在给定名称下引发的拒绝行为 */
function refusal(name) {
  return Object.assign(new Error('browser refusal'), { name })
}

/** 加载根据给定的脚本，在浏览器中显示通行密钥提示信息 */
function passkeyPrompts(script = {}) {
  const prompts = []
  const imports = { '@simplewebauthn/browser': passkeyBrowser(prompts, script) }
  const source = 'layers/ui/app/utils/passkeys.ts'
  return { ...loadSource(source, failures, undefined, false, imports), prompts }
}

test('an answered prompt becomes the input that completes its challenge', async () => {
  const options = []
  const passkeys = passkeyPrompts({
    /** 记录实际传给浏览器的 WebAuthn 选项 */
    inspect: (value) => options.push(value),
  })
  assert.equal(passkeys.passkeysSupported(), true)
  assert.deepEqual(await passkeys.passkeyAssertion(challenge), {
    challenge_id: 'passkey-challenge',
    credential: { id: 'fixture-credential' },
  })
  assert.deepEqual(await passkeys.passkeyRegistration(challenge, 'Laptop'), {
    challenge_id: 'passkey-challenge',
    credential: { id: 'fixture-credential' },
    name: 'Laptop',
  })
  assert.deepEqual(options, [challenge.public_key, challenge.public_key])
  assert.deepEqual(passkeys.prompts, ['assertion', 'registration'])
  assert.equal(passkeyPrompts({ supported: false }).passkeysSupported(), false)
})

test('a prompt that ends without an answer yields nothing and any other refusal is a stable failure', async () => {
  for (const name of ['NotAllowedError', 'AbortError']) {
    const passkeys = passkeyPrompts({ failure: refusal(name) })
    assert.equal(await passkeys.passkeyAssertion(challenge), null, name)
    assert.equal(await passkeys.passkeyRegistration(challenge, 'Laptop'), null, name)
  }

  // 其他拒绝情况会去掉浏览器相关的表述，并保留稳定的代码
  for (const name of ['SecurityError', 'NotSupportedError', 'Error']) {
    const passkeys = passkeyPrompts({ failure: refusal(name) })
    for (const prompt of [passkeys.passkeyAssertion, passkeys.passkeyRegistration])
      await assert.rejects(prompt(challenge, 'Laptop'), failures.ErrPasskeyUnavailable, name)
  }

  // 仅注册可以满足已经持有该账号通行密钥的设备
  const held = passkeyPrompts({ failure: refusal('InvalidStateError') })
  await assert.rejects(held.passkeyRegistration(challenge, 'Laptop'), failures.ErrPasskeyRegistered)
  await assert.rejects(held.passkeyAssertion(challenge), failures.ErrPasskeyUnavailable)
})

/** 安装一个遵循给定脚本的浏览器的账号的通行密钥列表 */
function passkeyList(script) {
  const stored = [{ id: 'first', name: 'Phone', created_at: '2026-11-01T00:00:00Z' }]
  const workspace = accountWorkspace({
    passkey: script,
    handlers: {
      /** 列出存储的通行密钥 */
      getAccountPasskeys: () => ({ passkeys: [...stored] }),
      /** 发起注册质询 */
      postAccountPasskeysBegin: () => challenge,
      /** 将已注册的通行密钥存储在其名下 */
      postAccountPasskeysFinish: ({ body }) => {
        stored.push({ id: 'second', name: body.name, created_at: '2026-11-18T00:00:00Z' })
        return { ok: true }
      },
    },
  })
  const list = workspace.mount('apps/account/app/components/SecurityPasskeys.vue')
  return { workspace, list }
}

test('enrolling a passkey stores the answered challenge under its name and lists it', async () => {
  const { workspace, list } = passkeyList()
  try {
    const state = list.state
    await state.load()
    state.passkeyName.value = 'Laptop'
    await state.addPasskey()
    assert.deepEqual(workspace.passkeys, ['registration'])

    // 回答的质询被存储在输入的名称下，然后再次读取列表
    const finished = workspace.calls.find((call) => call.operation === 'postAccountPasskeysFinish')
    assert.deepEqual(finished.body, {
      challenge_id: 'passkey-challenge',
      credential: { id: 'fixture-credential' },
      name: 'Laptop',
    })
    assert.deepEqual(
      state.passkeys.value.map((passkey) => passkey.name),
      ['Phone', 'Laptop'],
    )
    assert.equal(state.success.value, '通行密钥已添加。')
  } finally {
    list.close()
  }
})

test('a dismissed enrolment prompt changes nothing and a refused one is explained', async () => {
  const outcomes = [
    ['NotAllowedError', ''],
    ['InvalidStateError', '此设备上已有这个账号的通行密钥。'],
    ['SecurityError', unavailable],
  ]
  for (const [name, message] of outcomes) {
    const { workspace, list } = passkeyList({ failure: refusal(name) })
    try {
      await list.state.load()
      await list.state.addPasskey()
      assert.equal(list.state.error.value, message, name)
      assert.equal(list.state.success.value, '', name)
      assert.equal(list.state.busy.value, false)
      assert.deepEqual(operations(workspace).slice(-1), ['postAccountPasskeysBegin'], name)
    } finally {
      list.close()
    }
  }

  // 没有通行密钥的浏览器无法开始注册
  const { list } = passkeyList({ supported: false })
  assert.equal(list.state.supported, false)
  list.close()
})

test('passkeys that could not be read are a failure with a way to read them again', async () => {
  let failing = true
  const workspace = accountWorkspace({
    handlers: {
      /** 在测试数据恢复服务之前一直失败 */
      getAccountPasskeys: () => {
        if (failing) throw refusedRead()
        return { passkeys: [] }
      },
    },
  })
  const list = workspace.mount('apps/account/app/components/SecurityPasskeys.vue')
  try {
    await list.state.load()
    assert.equal(list.state.enrolled.error.value, 'Unavailable')
    assert.equal(list.state.enrolled.loaded.value, false)
    assert.equal(list.state.error.value, '')

    failing = false
    await list.state.load()
    assert.equal(list.state.enrolled.loaded.value, true)
    assert.deepEqual(list.state.passkeys.value, [])
  } finally {
    list.close()
  }
})

/** 为尚未进行会话验证的管理员进行管理员验证 */
function administratorVerification(script) {
  const workspace = accountWorkspace({
    user: administrator,
    path: '/admin/verify',
    middleware: 'admin',
    passkey: script,
  })
  workspace.sessions.admin = null
  allowPasskey(workspace, { admin: administrator })
  const page = workspace.mount('apps/account/app/pages/admin/verify.vue')
  return { workspace, page }
}

test('administrator verification with a passkey opens the management area', async () => {
  const { workspace, page } = administratorVerification()
  try {
    await page.state.passkey()
    assert.deepEqual(workspace.passkeys, ['assertion'])
    assert.deepEqual(operations(workspace), [
      'postAdminAuthPasskeyBegin',
      'postAdminAuthPasskeyFinish',
      'getAdminAuthSession',
    ])
    assert.deepEqual(workspace.navigation, ['/admin'])
    assert.equal(page.state.error.value, '')
  } finally {
    page.close()
  }
})

test('a dismissed administrator passkey prompt stays on the page without an error', async () => {
  const { workspace, page } = administratorVerification({ failure: refusal('NotAllowedError') })
  try {
    await page.state.passkey()
    assert.deepEqual(operations(workspace), ['postAdminAuthPasskeyBegin'])
    assert.deepEqual(workspace.navigation, [])
    assert.equal(page.state.error.value, '')
    assert.equal(page.state.busy.value, false)
  } finally {
    page.close()
  }

  // 显示验证被拒绝的原因，用户主动关闭提示时除外
  const refused = administratorVerification({ failure: refusal('SecurityError') })
  await refused.page.state.passkey()
  assert.equal(refused.page.state.error.value, unavailable)
  assert.deepEqual(refused.workspace.navigation, [])
  refused.page.close()

  const unsupported = administratorVerification({ supported: false })
  assert.equal(unsupported.page.state.passkeys, false)
  unsupported.page.close()
})
