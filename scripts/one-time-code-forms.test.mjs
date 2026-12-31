import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as vue from 'vue'
import {
  accountWorkspace,
  actionFeedback,
  fixtureAccount,
  operations,
  recordFocus,
  rejection,
  renewalRequired,
  settle,
  verificationPrompt,
} from './account-fixtures.mjs'

const components = 'apps/account/app/components/'
const enrolled = fixtureAccount({ totp_enabled: true })
const reentryNotice = '身份已确认。验证码只能使用一次，请输入新的验证码后再次提交。'

/** 将一个账号的两步验证形式与共享恢复码结合使用 */
function securityForms(workspace) {
  const scope = vue.effectScope()
  const recovery = scope.run(() => workspace.globals.useRecoveryCodes())
  const enrolment = workspace.mount(components + 'TotpEnrolment.vue', { recovery })
  const disabling = workspace.mount(components + 'TotpDisable.vue')
  const regeneration = workspace.mount(components + 'RecoveryCodeRegeneration.vue', { recovery })
  /** 处理每个表单和共享的恢复代码 */
  function close() {
    for (const form of [enrolment, disabling, regeneration]) form.close()
    scope.stop()
  }
  return {
    recovery,
    enrolment: enrolment.state,
    disabling: disabling.state,
    regeneration: regeneration.state,
    close,
  }
}

/** 模拟首次调用因需要近期认证而被拒绝，完成认证后可再次调用 */
function requireRenewalOnce(workspace, operation, result) {
  let attempts = 0
  workspace.handlers[operation] = () => {
    attempts++
    if (attempts === 1) throw renewalRequired()
    return result
  }
}

/** 在待处理的操作中完成密码验证 */
async function verifyWithPassword(prompt) {
  prompt.state.proof.password.value = 'synthetic-password'
  prompt.state.proof.factorCode.value = '000000'
  await prompt.state.verify()
  await settle()
}

test('regenerating recovery codes is not repeated after verification and asks for a new code', async () => {
  const workspace = accountWorkspace({ user: enrolled })
  requireRenewalOnce(workspace, 'postAccountRecoveryCodes', { recovery_codes: ['fresh-code'] })
  const prompt = verificationPrompt(workspace)
  const verification = workspace.globals.useReauthentication()
  const forms = securityForms(workspace)
  const focused = []
  recordFocus(forms.regeneration.entry.input, focused, 'regeneration')

  try {
    forms.regeneration.code.value = '123456'
    await forms.regeneration.regenerate()
    await settle()
    assert.equal(verification.pending.value.replay, false)
    assert.equal(prompt.element.open, true)
    assert.match(prompt.state.explanation.value, /回到表单重新输入验证码/)

    // 验证操作关闭提示框，返回到清空且专注的字段
    await verifyWithPassword(prompt)
    assert.equal(verification.pending.value, null)
    assert.equal(prompt.element.open, false)
    assert.equal(forms.regeneration.code.value, '')
    assert.equal(forms.regeneration.notice.value, reentryNotice)
    assert.deepEqual(focused, ['regeneration'])
    const submissions = operations(workspace).filter((name) => name === 'postAccountRecoveryCodes')
    assert.equal(submissions.length, 1)
    assert.deepEqual(forms.recovery.codes.value, [])

    // 仅提交新输入的代码
    forms.regeneration.code.value = '654321'
    await forms.regeneration.regenerate()
    assert.deepEqual(workspace.calls.at(-1).body, { code: '654321' })
    assert.deepEqual(forms.recovery.codes.value, ['fresh-code'])
    assert.equal(forms.regeneration.notice.value, '')
    assert.equal(forms.regeneration.success.value, '新的恢复码已生成，旧恢复码全部失效。')
  } finally {
    forms.close()
    prompt.close()
  }
})

test('disabling two-step verification is not repeated after verification', async () => {
  const workspace = accountWorkspace({ user: enrolled })
  requireRenewalOnce(workspace, 'postAccountTotpDisable', { ok: true })
  const prompt = verificationPrompt(workspace)
  const forms = securityForms(workspace)
  const focused = []

  try {
    await forms.disabling.show()
    recordFocus(forms.disabling.entry.input, focused, 'disable')
    forms.disabling.code.value = '123456'
    forms.regeneration.code.value = '777777'
    await forms.disabling.disable()
    await settle()
    await verifyWithPassword(prompt)

    assert.equal(forms.disabling.open.value, true)
    assert.equal(forms.disabling.code.value, '')
    assert.equal(forms.disabling.notice.value, reentryNotice)
    assert.equal(forms.regeneration.code.value, '777777')
    assert.deepEqual(focused, ['disable'])
    assert.equal(
      operations(workspace).filter((name) => name === 'postAccountTotpDisable').length,
      1,
    )
    assert.deepEqual(workspace.navigation, [])
  } finally {
    forms.close()
    prompt.close()
  }
})

test('an incorrect code keeps the setup while an expired setup can be replaced directly', async () => {
  const workspace = accountWorkspace()
  let issued = 0
  workspace.handlers.postAccountTotpBegin = () => ({
    secret: `setup-${++issued}`,
    uri: 'otpauth://fixture',
  })
  const forms = securityForms(workspace)
  const form = forms.enrolment
  const focused = []
  recordFocus(form.beginControl, focused, 'generate')
  try {
    await form.begin()
    form.code.value = '123456'
    workspace.handlers.postAccountTotpConfirm = () => {
      throw rejection(400, { errorCode: 'totp_code_invalid' })
    }
    await form.confirm()
    assert.equal(form.enrolment.value.secret, 'setup-1')
    assert.equal(form.needsNewCode.value, false)

    workspace.handlers.postAccountTotpConfirm = () => {
      throw rejection(400, { errorCode: 'totp_enrolment_expired' })
    }
    await form.confirm()
    assert.equal(form.enrolment.value, null)
    assert.equal(form.qr.value, '')
    assert.equal(form.code.value, '')
    assert.equal(form.needsNewCode.value, true)
    assert.deepEqual(focused, ['generate'])
    await form.begin()
    assert.equal(form.enrolment.value.secret, 'setup-2')
    assert.equal(form.needsNewCode.value, false)
  } finally {
    forms.close()
  }
})

test('enrolment keeps its secret after password verification and asks for a new code', async () => {
  const workspace = accountWorkspace()
  workspace.handlers.postAccountTotpBegin = () => ({ secret: 'first-secret', uri: 'otpauth://a' })
  requireRenewalOnce(workspace, 'postAccountTotpConfirm', { recovery_codes: ['enrolled-code'] })
  const prompt = verificationPrompt(workspace)
  const forms = securityForms(workspace)
  const focused = []
  recordFocus(forms.enrolment.entry.input, focused, 'enrolment')

  try {
    await forms.enrolment.begin()
    assert.equal(forms.enrolment.enrolment.value.secret, 'first-secret')
    assert.deepEqual(focused, ['enrolment'])
    forms.enrolment.code.value = '123456'
    await forms.enrolment.confirm()
    await settle()
    await verifyWithPassword(prompt)

    assert.equal(forms.enrolment.code.value, '')
    assert.equal(forms.enrolment.notice.value, reentryNotice)
    assert.equal(forms.enrolment.enrolment.value.secret, 'first-secret')
    assert.equal(operations(workspace).filter((name) => name === 'postAccountTotpBegin').length, 1)
    assert.equal(
      operations(workspace).filter((name) => name === 'postAccountTotpConfirm').length,
      1,
    )
    assert.deepEqual(focused, ['enrolment', 'enrolment'])

    forms.enrolment.code.value = '333333'
    forms.regeneration.code.value = '222222'
    forms.enrolment.cancel()
    assert.equal(forms.enrolment.code.value, '')
    assert.equal(forms.regeneration.code.value, '222222')
  } finally {
    forms.close()
    prompt.close()
  }
})

test('enrolment issues a new secret when verification replaced the browser session', async () => {
  const workspace = accountWorkspace()
  let issued = 0
  workspace.handlers.postAccountTotpBegin = () => ({
    secret: `secret-${++issued}`,
    uri: 'otpauth://fixture',
  })
  requireRenewalOnce(workspace, 'postAccountTotpConfirm', { recovery_codes: ['enrolled-code'] })
  const prompt = verificationPrompt(workspace)
  const forms = securityForms(workspace)

  try {
    await forms.enrolment.begin()
    forms.enrolment.code.value = '123456'
    await forms.enrolment.confirm()
    await settle()

    // 通行密钥登录会创建一个新的会话，该会话不再拥有之前的注册信息
    workspace.sessions.id = 'replacement-session'
    await verifyWithPassword(prompt)
    assert.equal(forms.enrolment.enrolment.value.secret, 'secret-2')
    assert.equal(forms.enrolment.code.value, '')
    assert.equal(
      forms.enrolment.notice.value,
      '身份已确认。请用身份验证器扫描新的二维码，再输入新的验证码。',
    )
    assert.equal(
      operations(workspace).filter((name) => name === 'postAccountTotpConfirm').length,
      1,
    )
  } finally {
    forms.close()
    prompt.close()
  }
})

test('an action without a one-time code still waits for explicit continuation', async () => {
  const workspace = accountWorkspace()
  const prompt = verificationPrompt(workspace)
  const verification = workspace.globals.useReauthentication()
  const feedback = actionFeedback(workspace)
  let attempts = 0

  try {
    await feedback.run(async () => {
      attempts++
      if (attempts === 1) throw renewalRequired()
    }, 'Saved')
    await settle()
    assert.equal(verification.pending.value.replay, true)
    assert.match(prompt.state.explanation.value, /确认是否继续原操作/)

    await verifyWithPassword(prompt)
    assert.equal(verification.pending.value.verified, true)
    assert.equal(attempts, 1)
    await verification.resume()
    assert.equal(attempts, 2)
    assert.equal(feedback.success.value, 'Saved')
  } finally {
    feedback.close()
    prompt.close()
  }
})

test('cancelling verification of a one-time code action leaves the entered code in place', async () => {
  const workspace = accountWorkspace({ user: enrolled })
  requireRenewalOnce(workspace, 'postAccountRecoveryCodes', { recovery_codes: ['fresh-code'] })
  const prompt = verificationPrompt(workspace)
  const forms = securityForms(workspace)

  try {
    forms.regeneration.code.value = '123456'
    await forms.regeneration.regenerate()
    await settle()
    prompt.state.cancel()
    await settle()
    assert.equal(prompt.element.open, false)
    assert.equal(forms.regeneration.code.value, '123456')
    assert.equal(forms.regeneration.notice.value, '')
    assert.equal(workspace.globals.useAccount().user.value.uid, 'fixture-account')
  } finally {
    forms.close()
    prompt.close()
  }
})

test('a late clipboard reply cannot mark a newly issued key as copied', async () => {
  const workspace = accountWorkspace()
  const pending = Promise.withResolvers()
  let issued = 0
  workspace.handlers.postAccountTotpBegin = () => ({
    secret: String(++issued),
    uri: 'otpauth://fixture',
  })
  const writes = []
  workspace.globals.navigator = {
    clipboard: {
      /** 模拟系统迟迟没有完成剪贴板操作 */
      writeText(text) {
        writes.push(text)
        return pending.promise
      },
    },
  }
  const forms = securityForms(workspace)

  try {
    const form = forms.enrolment
    await form.begin()
    const copying = form.copySecret()
    await form.begin()
    pending.resolve()
    await copying
    assert.deepEqual(writes, ['1'])
    assert.equal(form.enrolment.value.secret, '2')
    assert.equal(form.secretCopyStatus.value, '')
  } finally {
    forms.close()
  }
})
