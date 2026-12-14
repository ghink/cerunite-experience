import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as vue from 'vue'
import { rejection, settle } from './account-fixtures.mjs'
import { deferred } from './shell-fixtures.mjs'
import { authenticationWorkspace, continuation, noCaptcha } from './authentication-fixtures.mjs'

const request = 'a'.repeat(43)
const codeNotice = '收到邮件后，请输入 6 位验证码。'
const emailDelivery = { email: { login: true, register: true, reset: true }, sms: {} }
const container = 'apps/account/app/components/AuthForm.vue'

/** 将新的属性值应用到已挂载的步骤上，并使其生效 */
async function enter(step, values) {
  Object.assign(step.bound, values)
  await vue.nextTick()
}

/** 启动一个操作，等待直到它发送了第一个请求，并在完成后返回一个处理程序 */
async function begin(action) {
  const finished = action()
  await settle()
  return { finished }
}

/** 按顺序排列列出工作区调用的操作 */
function operations(workspace) {
  return workspace.calls.map((call) => call.operation)
}

/** 输入标识符后，加载登录表单 */
async function loginForm(workspace, identifier = 'person@example.test') {
  const flow = continuation()
  const delivery = { email: { login: true }, sms: { login: true } }
  const props = { captcha: noCaptcha, complete: flow.complete, delivery }
  const form = workspace.step('LoginForm', { identifier: '' }, props)
  await enter(form, { identifier })
  return { ...form, results: flow.results }
}

/** 用记录焦点的控件替换表单的代码字段 */
function recordCodeFocus(form) {
  const focused = []
  form.state.codeField.value = {
    /** 记录关注于代码字段 */
    focus: () => focused.push('code'),
    /** 记录关注于请求控制 */
    focusRequest: () => focused.push('request'),
  }
  return focused
}

/** 从表单请求一个代码，并以质询的形式回应请求 */
async function deliverCode(workspace, form, challenge = 'challenge') {
  const sending = await begin(form.state.contact.send)
  workspace.calls.at(-1).resolve({ challenge_id: challenge })
  await sending.finished
}

test('work is current until its input changes, and nothing is current once its owner is disposed', async () => {
  const { useAttemptGuard } = authenticationWorkspace().globals
  const input = vue.ref('first')
  const cleared = []
  const scope = vue.effectScope()
  const guard = scope.run(() =>
    useAttemptGuard(
      () => input.value,
      () => cleared.push(input.value),
    ),
  )

  const generation = guard.capture()
  assert.equal(guard.current(generation), true)
  input.value = 'second'
  assert.equal(guard.current(generation), false)
  assert.deepEqual(cleared, ['second'])

  // 只有在引发失败的尝试仍然有效时，失败才会被传递
  const observed = []
  await assert.rejects(
    guard.attempt(async () => {
      throw new Error('raised for the current input')
    }),
    /current input/,
  )
  await guard.attempt(async () => {
    input.value = 'third'
    throw new Error('raised for a replaced input')
  })
  await guard.attempt(async (current) => observed.push(current()))

  // 终止正在进行的任务，并拒绝后续开始的任务
  scope.stop()
  assert.equal(guard.current(guard.capture()), false)
  await guard.attempt(async (current) => observed.push(current()))
  assert.deepEqual(observed, [true, false])
})

test('an accepted result opens the step it asks for and a finished sign-in replaces the form', async () => {
  const device = { request: `device.${request}`, ui_locales: 'fr-CA en' }
  const destinations = [
    [{ request }, { path: '/authorize', query: { request } }],
    [device, { path: '/device', query: device }],
    [{ next: '/profile' }, '/profile'],
  ]
  for (const [query, location] of destinations) {
    const workspace = authenticationWorkspace({ query })
    const page = workspace.page(container)
    try {
      const state = page.state
      await state.complete({ mfa_required: true, challenge_id: 'second-step' })
      assert.equal(state.mfaChallenge.value, 'second-step')
      await state.complete({ password_change_required: true, challenge_id: 'new-password' })
      assert.equal(state.passwordChangeChallenge.value, 'new-password')
      assert.equal(state.mfaChallenge.value, '')
      assert.equal(workspace.refreshes, 0)

      await state.complete({ user: {} })
      assert.equal(workspace.refreshes, 1)
      assert.deepEqual(workspace.navigation, [{ location, options: { replace: true } }])
    } finally {
      page.close()
    }
  }
})

test('code sign-in offers only configured delivery channels and withdraws disabled challenges', async () => {
  const workspace = authenticationWorkspace()
  const form = await loginForm(workspace)
  try {
    const { state } = form
    state.method.value = 'code'
    await enter(form, { delivery: { email: {}, sms: { login: true } } })
    assert.equal(state.identifierLabel.value, '手机号码')
    await state.sendCode()
    assert.deepEqual(operations(workspace), [])

    await enter(form, { identifier: '+447123456789' })
    const sent = await begin(state.sendCode)
    assert.deepEqual(operations(workspace), ['postAuthCode'])
    workspace.calls[0].resolve({ challenge_id: 'sent' })
    await sent.finished
    assert.equal(state.codeNotice.value, '收到短信后，请输入 6 位验证码。')

    await enter(form, { delivery: { email: { login: true }, sms: {} } })
    assert.equal(state.identifierLabel.value, '电子邮箱')
    assert.equal(state.challenge.value, '')
    assert.equal(state.canSendCode.value, false)
    await enter(form, { identifier: 'person@example.test' })
    assert.equal(state.canSendCode.value, true)
    await enter(form, { delivery: { email: {}, sms: {} } })
    assert.equal(state.codeAvailable.value, false)
    assert.equal(state.method.value, 'password')
    await state.sendCode()
    assert.deepEqual(operations(workspace), ['postAuthCode'])
  } finally {
    form.close()
  }
})

test('the application of a request is read by its typed operation and offers its delivery routes', async () => {
  const workspace = authenticationWorkspace({ query: { request } })
  const page = workspace.page(container, { mode: 'login' })
  try {
    const { application } = page.state
    await settle()
    assert.deepEqual(
      workspace.calls.map((call) => [call.operation, call.params]),
      [['getOidcInteractionById', { id: request }]],
    )
    assert.equal(application.loading.value, true)
    assert.equal(page.state.emailLinkAvailable.value, false)

    workspace.calls[0].resolve({
      client: { client_id: 'shop', name: 'Shop' },
      message_delivery: { email: { login: true } },
    })
    await settle()
    assert.equal(application.interaction.value.client.name, 'Shop')
    assert.equal(application.loading.value, false)
    assert.equal(application.expired.value, false)
    assert.equal(page.state.emailLinkAvailable.value, true)
    const denial = new URL(page.state.denialAddress.value)
    assert.equal(denial.origin, 'https://issuer.example.test')
    assert.equal(denial.pathname, '/oidc/deny')
    assert.equal(denial.searchParams.get('request'), request)
    assert.equal(page.state.applicationName.value, 'Shop')

    // 设备操作读取设备请求，并提取之前显示的应用
    const device = 'device.' + 'b'.repeat(43)
    workspace.route.query.request = device
    await settle()
    assert.equal(application.interaction.value, null)
    assert.equal(page.state.emailLinkAvailable.value, false)
    assert.deepEqual(
      [workspace.calls[1].operation, workspace.calls[1].params],
      ['getDeviceInteractionById', { id: device }],
    )
    workspace.calls[1].resolve({ device: true, client: { client_id: 'device-client', name: 'TV' } })
    await settle()
    assert.equal(page.state.denialAddress.value, '')
    assert.equal(page.state.deviceRequest.value, device)

    // 没有请求的页面不会显示任何应用信息
    workspace.route.query.request = undefined
    await settle()
    assert.equal(workspace.calls.length, 2)
    assert.equal(application.loading.value, false)
  } finally {
    page.close()
  }
})

test('an ended request replaces the forms with a way to sign in without it', async () => {
  for (const errorCode of [
    'authorisation_request_expired',
    'device_authorisation_expired',
    'application_login_expired',
  ]) {
    const workspace = authenticationWorkspace({ query: { request, next: '/security' } })
    const page = workspace.page(container)
    try {
      const { application } = page.state
      await settle()
      workspace.calls[0].reject(rejection(400, { errorCode, publicMessage: 'Request expired' }))
      await settle()
      assert.equal(application.expired.value, true, errorCode)
      assert.equal(application.error.value, 'Request expired')
      assert.equal(application.interaction.value, null)

      // 保持页面和返回目标不变，并丢弃请求，不会记录历史记录
      await page.state.leaveApplication()
      assert.deepEqual(workspace.navigation, [
        { location: { path: '/login', query: { next: '/security' } }, options: { replace: true } },
      ])
    } finally {
      page.close()
    }
  }
})

test('a temporary failure keeps the forms and can be read again, and a stale answer never ends the request', async () => {
  const workspace = authenticationWorkspace({ query: { request } })
  const page = workspace.page(container)
  try {
    const { application } = page.state
    await settle()
    workspace.calls[0].reject(rejection(503, { publicMessage: 'Unavailable' }))
    await settle()
    assert.equal(application.expired.value, false)
    assert.equal(application.error.value, 'Unavailable')

    const reading = application.load()
    await settle()
    assert.equal(application.error.value, '')
    assert.equal(workspace.calls[1].operation, 'getOidcInteractionById')

    // 对于页面已离开的请求，其答案将被忽略
    const other = 'c'.repeat(43)
    workspace.route.query.request = other
    await settle()
    workspace.calls[1].reject(rejection(400, { errorCode: 'authorisation_request_expired' }))
    await reading
    await settle()
    assert.equal(application.expired.value, false)
    assert.equal(application.loading.value, true)
    assert.deepEqual(workspace.calls[2].params, { id: other })
  } finally {
    page.close()
  }
})

test('restart returns to the credential step and keeps the identifier, request and return target', async () => {
  const workspace = authenticationWorkspace({ query: { request, next: '/security' } })
  const page = workspace.page(container)
  try {
    const state = page.state
    state.identifier.value = 'person@example.test'
    for (const result of [
      { password_change_required: true, challenge_id: 'new-password' },
      { mfa_required: true, challenge_id: 'second-step' },
    ]) {
      await state.complete(result)
      state.flow.restart()
      assert.equal(state.passwordChangeChallenge.value, '')
      assert.equal(state.mfaChallenge.value, '')
    }

    assert.equal(state.identifier.value, 'person@example.test')
    assert.deepEqual(state.preserve.value, { request, next: '/security' })
    assert.deepEqual(workspace.navigation, [])
  } finally {
    page.close()
  }
})

test('a session that arrives after a restart, another request or disposal never navigates', async () => {
  for (const change of ['restart', 'request', 'dispose']) {
    let release
    const session = new Promise((resolve) => (release = resolve))
    const workspace = authenticationWorkspace({
      query: { request },
      /** 在测试释放之前，暂缓读取会话数据 */
      session: () => session,
    })
    const page = workspace.page(container)
    const finishing = page.state.complete({ user: {} })

    if (change === 'restart') page.state.flow.restart()
    else if (change === 'request') workspace.route.query.request = 'b'.repeat(43)
    else page.close()
    release({ user: {} })
    await finishing
    assert.deepEqual(workspace.navigation, [], change)
    if (change !== 'dispose') page.close()
  }
})

test('simultaneous retries of an accepted sign-in share one session read and navigation', async () => {
  const pending = Promise.withResolvers()
  let attempts = 0
  const workspace = authenticationWorkspace({
    /** 在调用者都请求之前，保留重试机会 */
    session: () => (++attempts === 1 ? null : pending.promise),
  })
  const scope = vue.effectScope()
  const completion = scope.run(() => workspace.globals.useAuthenticationCompletion())
  try {
    await completion.finish('', '/security')
    const first = completion.resume()
    const second = completion.resume()
    assert.equal(attempts, 2)
    pending.resolve({ user: {} })
    await Promise.all([first, second])
    assert.deepEqual(workspace.navigation, [{ location: '/security', options: { replace: true } }])
  } finally {
    scope.stop()
  }
})

for (const change of ['identifier', 'method', 'request', 'dispose']) {
  for (const answer of ['second step', 'password change', 'session']) {
    test(`a sign-in answered with a ${answer} after the ${change} changed keeps the result with its owner`, async () => {
      const workspace = authenticationWorkspace({ query: { request } })
      const form = await loginForm(workspace)
      form.state.password.value = 'synthetic-password'
      const submitting = await begin(form.state.submit)
      assert.equal(workspace.calls[0].body.identifier, 'person@example.test')
      assert.equal(workspace.calls[0].body.request_id, request)

      // 更改提交的内容，因为其答复尚未完成
      if (change === 'identifier') await enter(form, { identifier: 'later@example.test' })
      else if (change === 'method') form.state.method.value = 'code'
      else if (change === 'request') workspace.route.query.request = 'b'.repeat(43)
      else form.close()
      const results = {
        'second step': { mfa_required: true, challenge_id: 'late' },
        'password change': { password_change_required: true, challenge_id: 'late' },
        session: { user: {} },
      }
      workspace.calls[0].resolve(results[answer])
      await submitting.finished

      // 修正后的标识符保留了输入的密码；其他任何更改都会清除该密码
      const committed = answer === 'session' && ['identifier', 'method'].includes(change)
      assert.deepEqual(form.results, committed ? [results.session] : [])
      assert.equal(form.state.error.value, '')
      assert.equal(form.state.password.value, change === 'identifier' ? 'synthetic-password' : '')
      if (change !== 'dispose') form.close()
    })
  }
}

test('a failure that arrives after the form changed leaves no error', async () => {
  const workspace = authenticationWorkspace()
  const form = await loginForm(workspace)
  try {
    form.state.password.value = 'synthetic-password'
    const submitting = await begin(form.state.submit)
    await enter(form, { identifier: 'later@example.test' })
    workspace.calls[0].reject(rejection(400, { publicMessage: 'Late failure' }))
    await submitting.finished
    assert.equal(form.state.error.value, '')

    // 当前形式的失败被显示出来
    const again = await begin(form.state.submit)
    workspace.calls[1].reject(rejection(400, { publicMessage: 'Wrong password' }))
    await again.finished
    assert.equal(form.state.error.value, 'Wrong password')
    assert.equal(form.state.password.value, 'synthetic-password')
  } finally {
    form.close()
  }
})

test('a contact corrected while captcha is pending receives no stale delivery', async () => {
  const workspace = authenticationWorkspace()
  const captcha = deferred()
  const form = workspace.step(
    'RegistrationForm',
    { identifier: 'first@example.test' },
    {
      delivery: emailDelivery,
      /** 等待访客完成待处理的验证码 */
      captcha: () => captcha.promise,
      complete: continuation().complete,
    },
  )

  try {
    const pending = await begin(form.state.contact.send)
    await enter(form, { identifier: 'corrected@example.test' })
    captcha.resolve(undefined)
    await pending.finished
    assert.deepEqual(operations(workspace), [])
    assert.equal(form.state.challenge.value, '')
    assert.equal(form.state.cooldown.value, 0)
  } finally {
    form.close()
  }
})

test('a delivered code belongs to the contact, method and request it was sent for', async () => {
  const workspace = authenticationWorkspace({ query: { request } })
  const form = await loginForm(workspace, 'first@example.test')
  try {
    // 丢弃为替换联系人发出的质询
    const state = form.state
    state.method.value = 'code'
    const first = await begin(state.contact.send)
    await enter(form, { identifier: 'second@example.test' })
    workspace.calls[0].resolve({ challenge_id: 'old' })
    await first.finished
    assert.equal(state.challenge.value, '')
    assert.equal(state.cooldown.value, 0)

    // 丢弃为替换授权请求发出的质询
    const second = await begin(state.contact.send)
    assert.equal(workspace.calls[1].body.identifier, 'second@example.test')
    workspace.route.query.request = 'b'.repeat(43)
    workspace.calls[1].resolve({ challenge_id: 'other-request' })
    await second.finished
    assert.equal(state.challenge.value, '')

    // 新请求从首选方式开始，重新选择验证码后，切回密码应忽略迟到的发送错误
    assert.equal(state.method.value, 'password')
    state.method.value = 'code'
    const third = await begin(state.sendCode)
    state.method.value = 'password'
    workspace.calls[2].reject(rejection(500, { publicMessage: 'Delivery failed' }))
    await third.finished
    assert.equal(state.error.value, '')
    assert.equal(state.challenge.value, '')
  } finally {
    form.close()
  }
})

test('the code notice stays through a rejected code and focus moves to the code field', async () => {
  const workspace = authenticationWorkspace()
  const form = await loginForm(workspace)
  const focused = recordCodeFocus(form)
  try {
    const state = form.state
    state.method.value = 'code'
    assert.equal(state.codeNotice.value, '')
    await deliverCode(workspace, form)
    assert.equal(workspace.calls[0].operation, 'postAuthCode')
    assert.equal(workspace.calls[0].body.purpose, 'login')
    assert.equal(state.codeNotice.value, codeNotice)
    assert.equal(state.cooldown.value, 60)
    assert.deepEqual(focused, ['code'])

    // 被拒绝的代码会留下一个投递通知，位于代码字段旁边
    state.code.value = '000000'
    const submitting = await begin(state.submit)
    assert.deepEqual(workspace.calls[1].body, { challenge_id: 'challenge', code: '000000' })
    workspace.calls[1].reject(rejection(400, { publicMessage: 'Wrong' }))
    await submitting.finished
    assert.equal(state.error.value, 'Wrong')
    assert.equal(state.codeNotice.value, codeNotice)

    await enter(form, { identifier: 'other@example.test' })
    assert.equal(state.codeNotice.value, '')
    assert.equal(state.error.value, '')
  } finally {
    form.close()
  }
})

test('a rate-limited code request adopts the server delay, and a stale one does not block another contact', async () => {
  const workspace = authenticationWorkspace()
  const form = await loginForm(workspace)
  try {
    const state = form.state
    state.method.value = 'code'
    const limited = { retryAfter: 125, publicMessage: 'Wait before requesting another code' }
    const first = await begin(state.contact.send)
    workspace.calls[0].reject(rejection(429, limited))
    await first.finished
    assert.equal(state.cooldown.value, 125)
    assert.equal(state.error.value, 'Wait before requesting another code')
    workspace.advance(65)
    assert.equal(state.cooldown.value, 60)
    workspace.advance(60)
    assert.equal(state.cooldown.value, 0)

    // 对于不再输入的联系人信息所报告的限制被忽略
    const second = await begin(state.contact.send)
    await enter(form, { identifier: 'second@example.test' })
    workspace.calls[1].reject(rejection(429, { retryAfter: 600 }))
    await second.finished
    assert.equal(state.cooldown.value, 0)
    assert.equal(state.error.value, '')
  } finally {
    form.close()
  }
})

test('submitting before a code was requested names the missing step and moves focus to its control', async () => {
  const workspace = authenticationWorkspace()
  const form = await loginForm(workspace)
  const focused = recordCodeFocus(form)
  try {
    form.state.method.value = 'code'
    form.state.code.value = '123456'
    await form.state.submit()
    assert.deepEqual(workspace.calls, [])
    assert.equal(form.state.error.value, '请先获取验证码。')
    assert.deepEqual(focused, ['request'])
  } finally {
    form.close()
  }
})

test('only the control that was used shows work in progress while every step is unavailable', async () => {
  const workspace = authenticationWorkspace()
  const form = await loginForm(workspace)
  const passkey = workspace.step('PasskeyLogin', {}, { complete: continuation().complete })
  try {
    // 请求验证码会占用页面，但不会触发提交控件
    form.state.method.value = 'code'
    const sending = await begin(form.state.contact.send)
    assert.equal(form.state.sending.value, true)
    assert.equal(form.state.busy.value, true)
    assert.equal(passkey.state.busy.value, true)
    assert.equal(passkey.state.working.value, false)
    await passkey.state.authenticate()
    await form.state.submit()
    assert.deepEqual(operations(workspace), ['postAuthCode'])

    workspace.calls[0].resolve({ challenge_id: 'challenge' })
    await sending.finished
    assert.equal(form.state.sending.value, false)
    assert.equal(form.state.busy.value, false)
    assert.equal(passkey.state.busy.value, false)

    // 提交表单，其他步骤尚未标记
    form.state.code.value = '123456'
    const submitting = await begin(form.state.submit)
    assert.equal(form.state.working.value, true)
    assert.equal(form.state.sending.value, false)
    assert.equal(passkey.state.working.value, false)
    workspace.calls[1].resolve({ user: {} })
    await submitting.finished
  } finally {
    passkey.close()
    form.close()
  }
})

test('an abandoned step frees the page at once and its late answer changes nothing', async () => {
  const workspace = authenticationWorkspace()
  const flow = continuation()
  const props = { challengeId: 'second-step', complete: flow.complete }
  const step = workspace.step('SecondFactorStep', {}, props)
  step.state.code.value = '123456'
  const verifying = await begin(step.state.submit)
  assert.equal(workspace.activity.value, 1)

  // 在验证进行中时，保持该步骤不变
  step.close()
  assert.equal(workspace.activity.value, 0)
  const form = await loginForm(workspace)
  try {
    assert.equal(form.state.busy.value, false)
    workspace.calls[0].resolve({ user: {} })
    await verifying.finished
    assert.equal(workspace.activity.value, 0)
    assert.deepEqual(flow.results, [])
  } finally {
    form.close()
  }
})

test('a rejection that names the other entry page offers it with the request and return target', async () => {
  const query = { request: 'pending-application', next: '/profile' }
  const cases = [
    ['RegistrationForm', 'verified_contact_exists', 'login'],
    ['LoginForm', 'verified_contact_missing', 'register'],
  ]
  for (const [name, errorKey, page] of cases) {
    const workspace = authenticationWorkspace({ query })
    const props = { delivery: emailDelivery, captcha: noCaptcha, complete: continuation().complete }
    const form = workspace.step(name, { identifier: '' }, props)
    await enter(form, { identifier: 'person@example.test' })
    try {
      const state = form.state
      if (name === 'LoginForm') state.method.value = 'code'
      await deliverCode(workspace, form)
      state.code.value = '123456'

      // 拒绝使用命名其他条目页面的密钥进行提交
      const submitting = await begin(state.submit)
      const message = 'Use the indicated account action'
      workspace.calls[1].reject(rejection(409, { errorKey, publicMessage: message }))
      await submitting.finished
      assert.equal(state.alternative.value, page)
      assert.equal(state.error.value, message)

      // 该建议与待处理的请求相关联，并已通过联系方式撤回
      const link = workspace.step('EntryAlternative', {}, { page })
      assert.equal(link.state.offered.value, true)
      assert.deepEqual(link.state.preserve.value, query)
      link.close()
      await enter(form, { identifier: 'other@example.test' })
      assert.equal(state.alternative.value, '')
    } finally {
      form.close()
    }
  }

  // 在关闭状态下，不建议注册
  const closed = authenticationWorkspace({ config: { registration: false } })
  const link = closed.step('EntryAlternative', {}, { page: 'register' })
  assert.equal(link.state.offered.value, false)
  link.close()
})

test('registration submits the verified contact with the name and password', async () => {
  const workspace = authenticationWorkspace()
  const flow = continuation()
  const props = { delivery: emailDelivery, captcha: noCaptcha, complete: flow.complete }
  const form = workspace.step('RegistrationForm', { identifier: '' }, props)
  await enter(form, { identifier: 'person@example.test' })
  try {
    const state = form.state
    await deliverCode(workspace, form)
    assert.equal(workspace.calls[0].body.purpose, 'register')
    state.displayName.value = 'Person'
    state.code.value = '123456'
    state.password.value = 'synthetic-password'

    const submitting = await begin(state.submit)
    assert.equal(workspace.calls[1].operation, 'postAuthRegister')
    assert.deepEqual(workspace.calls[1].body, {
      challenge_id: 'challenge',
      code: '123456',
      password: 'synthetic-password',
      display_name: 'Person',
    })
    await enter(form, { identifier: 'autofilled@example.test' })
    workspace.calls[1].resolve({ user: {} })
    await submitting.finished
    assert.deepEqual(flow.results, [{ user: {} }])
  } finally {
    form.close()
  }
})

test('a password reset returns to sign-in with the pending request and keeps its entries while the contact is corrected', async () => {
  let interrupted = true
  const workspace = authenticationWorkspace({
    query: { request, next: '/security' },
    /** 简要阻止登录目标页面打开 */
    navigate: () => (interrupted ? false : undefined),
  })
  const page = workspace.page(container, { mode: 'reset' })
  const form = workspace.step(
    'PasswordResetForm',
    { identifier: '' },
    { delivery: emailDelivery, captcha: noCaptcha, complete: page.state.completeReset },
  )
  await enter(form, { identifier: 'first@example.test' })
  try {
    const state = form.state
    state.password.value = 'synthetic-password'
    state.totpCode.value = '654321'
    await enter(form, { identifier: 'person@example.test' })
    assert.equal(state.password.value, 'synthetic-password')
    assert.equal(state.totpCode.value, '654321')

    // 将密码替换为已验证的联系人，并同时使用两个代码
    await deliverCode(workspace, form)
    assert.equal(
      workspace.calls.find((call) => call.operation === 'postAuthCode').body.purpose,
      'reset',
    )
    state.code.value = '123456'
    const submitting = await begin(state.submit)
    const reset = workspace.calls.find((call) => call.operation === 'postAuthReset')
    assert.deepEqual(reset.body, {
      challenge_id: 'challenge',
      code: '123456',
      password: 'synthetic-password',
      totp_code: '654321',
    })
    await enter(form, { identifier: 'autofilled@example.test' })
    reset.resolve({ ok: true })
    await submitting.finished

    assert.equal(state.password.value, '')
    assert.equal(state.totpCode.value, '')
    const location = { path: '/login', query: { request, next: '/security', updated: '1' } }
    assert.deepEqual(workspace.navigation, [{ location }])
    assert.ok(page.state.completion.value.error)
    interrupted = false
    await page.state.resume()
    assert.deepEqual(workspace.navigation, [{ location }, { location }])
    assert.equal(workspace.calls.filter((call) => call.operation === 'postAuthReset').length, 1)
  } finally {
    form.close()
    page.close()
  }
})

test('a completed registration or password reset belongs only to the submitting page', async () => {
  for (const name of ['RegistrationForm', 'PasswordResetForm']) {
    for (const departure of ['request', 'dispose']) {
      const workspace = authenticationWorkspace({ query: { request } })
      const flow = continuation()
      const form = workspace.step(
        name,
        { identifier: 'person@example.test' },
        { delivery: emailDelivery, captcha: noCaptcha, complete: flow.complete },
      )
      try {
        await deliverCode(workspace, form)
        form.state.code.value = '123456'
        form.state.password.value = 'synthetic-password'
        const submitting = await begin(form.state.submit)

        // 在服务器确认原始提交之前，切换页面
        if (departure === 'request') workspace.route.query.request = 'b'.repeat(43)
        else form.close()
        workspace.calls[1].resolve(name === 'RegistrationForm' ? { user: {} } : { ok: true })
        await submitting.finished
        assert.deepEqual(flow.results, [])
        assert.deepEqual(workspace.navigation, [])
      } finally {
        if (departure !== 'dispose') form.close()
      }
    }
  }
})

/** 为输入的地址挂载电子邮件链接请求，并记录相关事件 */
function linkRequest(workspace, purpose = 'login', identifier = 'person@example.test') {
  const events = []
  const props = { identifier, purpose, captcha: noCaptcha }
  const step = workspace.step('EmailLinkRequest', {}, props, {
    /** 记录未提供电子邮件地址的请求 */
    'missing-email': () => events.push('missing-email'),
  })
  return { ...step, events }
}

/** 从步骤中发送一个链接，并解决或拒绝其请求 */
async function deliverLink(workspace, step, failure) {
  const sending = await begin(step.state.send)
  if (failure) workspace.calls.at(-1).reject(failure)
  else workspace.calls.at(-1).resolve({ ok: true })
  await sending.finished
}

test('an email link shows a persistent notice and cannot be sent again during its countdown', async () => {
  const workspace = authenticationWorkspace()
  const step = linkRequest(workspace)
  try {
    const state = step.state
    assert.equal(state.label.value, '发送邮件登录链接')
    await deliverLink(workspace, step)
    assert.deepEqual(workspace.calls[0].body, {
      email: 'person@example.test',
      purpose: 'login',
      request_id: '',
    })
    assert.equal(
      state.notice.value,
      '若该邮箱可用于此操作，邮件链接将发送到邮箱。登录链接需在当前浏览器打开。',
    )
    assert.equal(state.wait.value, 60)
    assert.equal(state.label.value, '60 秒后重发')

    // 在倒计时结束之前，进一步的请求将在本地被拒绝
    await state.send()
    assert.equal(workspace.calls.length, 1)
    workspace.advance(60)
    assert.equal(state.wait.value, 0)
    assert.equal(state.label.value, '重新发送邮件链接')
    await deliverLink(workspace, step)
    assert.equal(workspace.calls.length, 2)
    assert.equal(state.wait.value, 60)
  } finally {
    step.close()
  }
})

test('the link notice follows its address and purpose', async () => {
  const workspace = authenticationWorkspace()
  const step = linkRequest(workspace, 'reset')
  try {
    const state = step.state
    await deliverLink(workspace, step)
    assert.equal(state.notice.value, '若该邮箱可用于此操作，密码重置链接将发送到邮箱，请查收。')
    assert.equal(workspace.calls[0].body.purpose, 'reset')

    await enter(step, { identifier: 'other@example.test' })
    assert.equal(state.notice.value, '')
    assert.equal(state.wait.value, 0)
    assert.equal(state.label.value, '发送密码重置邮件链接')
  } finally {
    step.close()
  }
})

test('a link sent to an address that has since changed leaves no notice or countdown', async () => {
  const workspace = authenticationWorkspace()
  const step = linkRequest(workspace, 'login', 'first@example.test')
  try {
    const sending = await begin(step.state.send)
    await enter(step, { identifier: 'second@example.test' })
    workspace.calls[0].resolve({ ok: true })
    await sending.finished
    assert.equal(step.state.notice.value, '')
    assert.equal(step.state.wait.value, 0)
  } finally {
    step.close()
  }
})

test('a rate-limited link request adopts the server delay and a missing address is reported', async () => {
  const workspace = authenticationWorkspace()
  const step = linkRequest(workspace, 'login', 'username')
  try {
    await step.state.send()
    assert.deepEqual(workspace.calls, [])
    assert.equal(step.state.error.value, '请先填写邮箱地址。')
    assert.deepEqual(step.events, ['missing-email'])

    await enter(step, { identifier: 'person@example.test' })
    assert.equal(step.state.error.value, '')
    const limited = rejection(429, { retryAfter: 900, publicMessage: 'Slow down' })
    await deliverLink(workspace, step, limited)
    assert.equal(step.state.error.value, 'Slow down')
    assert.equal(step.state.wait.value, 900)
    assert.equal(step.state.notice.value, '')
  } finally {
    step.close()
  }
})

/** 输入通行密钥，并启动登录流程，直至浏览器提示 */
async function passkeySignIn(workspace) {
  const flow = continuation()
  const step = workspace.step('PasskeyLogin', {}, { complete: flow.complete })
  const signing = await begin(step.state.authenticate)
  workspace.calls[0].resolve({ challenge_id: 'passkey-challenge', public_key: {} })
  await settle()
  return { step, signing, results: flow.results }
}

test('a passkey sign-in continues the flow with the answered challenge', async () => {
  const workspace = authenticationWorkspace()
  const { step, signing, results } = await passkeySignIn(workspace)
  try {
    assert.deepEqual(workspace.prompts, ['assertion'])
    assert.deepEqual(operations(workspace), ['postAuthPasskeyBegin', 'postAuthPasskeyFinish'])
    assert.deepEqual(workspace.calls[1].body, {
      challenge_id: 'passkey-challenge',
      credential: { id: 'fixture-credential' },
    })
    workspace.calls[1].resolve({ user: {} })
    await signing.finished
    assert.deepEqual(results, [{ user: {} }])
    assert.equal(step.state.error.value, '')
  } finally {
    step.close()
  }
})

test('passkey autofill leaves the form available until the user selects a credential', async () => {
  const workspace = authenticationWorkspace()
  const flow = continuation()
  workspace.passkey.autofill = true
  const step = workspace.page('apps/account/app/components/PasskeyLogin.vue', {
    complete: flow.complete,
  })
  try {
    const signing = step.state.offerAutofill()
    await settle()
    assert.equal(step.state.busy.value, false)
    workspace.calls[0].resolve({ challenge_id: 'conditional-challenge', public_key: {} })
    await settle()
    assert.deepEqual(workspace.prompts, ['autofill'])
    assert.equal(workspace.calls[1].body.challenge_id, 'conditional-challenge')
    workspace.calls[1].resolve({ user: {} })
    await signing
    assert.deepEqual(flow.results, [{ user: {} }])
  } finally {
    step.close()
  }
})

test('a dismissed passkey prompt leaves no error and an unusable one is explained', async () => {
  const outcomes = [
    ['NotAllowedError', ''],
    ['AbortError', ''],
    ['SecurityError', '此浏览器或设备暂时无法使用通行密钥，请改用其他方式。'],
  ]
  for (const [name, message] of outcomes) {
    const workspace = authenticationWorkspace()
    workspace.passkey.failure = Object.assign(new Error('browser refusal'), { name })
    const { step, signing, results } = await passkeySignIn(workspace)
    await signing.finished
    assert.deepEqual(operations(workspace), ['postAuthPasskeyBegin'], name)
    assert.equal(step.state.error.value, message, name)
    assert.deepEqual(results, [])
    assert.equal(step.state.busy.value, false)
    step.close()
  }

  // 没有通行密钥的浏览器无法完成该步骤
  const workspace = authenticationWorkspace()
  workspace.passkey.supported = false
  const step = workspace.step('PasskeyLogin', {}, { complete: continuation().complete })
  assert.equal(step.state.supported, false)
  step.close()
})

test('the second step keeps a submitted verification until its answer arrives', async () => {
  const workspace = authenticationWorkspace()
  const flow = continuation()
  const events = []
  const props = { challengeId: 'second-step', complete: flow.complete }
  const step = workspace.step('SecondFactorStep', {}, props, {
    /** 记录重新启动的请求 */
    restart: () => events.push('restart'),
  })
  try {
    const state = step.state
    state.code.value = '123456'
    const verifying = await begin(state.submit)
    assert.equal(workspace.calls[0].operation, 'postAuthMfa')
    assert.deepEqual(workspace.calls[0].body, { challenge_id: 'second-step', code: '123456' })
    workspace.calls[0].resolve({ user: {} })
    await verifying.finished
    assert.deepEqual(flow.results, [{ user: {} }])
    assert.equal(state.code.value, '')

    // 在响应处理之前保留提交的验证信息
    state.code.value = '654321'
    const late = await begin(state.submit)
    state.restart()
    assert.equal(state.code.value, '654321')
    assert.deepEqual(events, [])
    workspace.calls[1].resolve({ user: {} })
    await late.finished
    assert.equal(flow.results.length, 2)
    assert.equal(state.code.value, '')
    state.restart()
    assert.deepEqual(events, ['restart'])
    assert.equal(state.error.value, '')
  } finally {
    step.close()
  }
})

test('password replacement keeps the submitted result and permits restart once idle', async () => {
  const workspace = authenticationWorkspace()
  const flow = continuation()
  const events = []
  const props = { challengeId: 'expired-password', complete: flow.complete }
  const step = workspace.step('ForcedPasswordChange', {}, props, {
    /** 记录重新启动的请求 */
    restart: () => events.push('restart'),
  })
  try {
    const state = step.state
    state.password.value = 'synthetic-password'
    state.confirmation.value = 'another-password'
    await state.submit()
    assert.deepEqual(workspace.calls, [])
    assert.equal(state.error.value, '两次输入的密码不一致。')

    // 在存储替换内容时保留结果
    state.confirmation.value = 'synthetic-password'
    const replacing = await begin(state.submit)
    assert.deepEqual(workspace.calls[0].body, {
      challenge_id: 'expired-password',
      password: 'synthetic-password',
    })
    state.restart()
    assert.deepEqual(events, [])
    workspace.calls[0].resolve({ mfa_required: true, challenge_id: 'late-mfa' })
    await replacing.finished
    assert.equal(state.password.value, '')
    assert.equal(state.confirmation.value, '')
    assert.deepEqual(flow.results, [{ mfa_required: true, challenge_id: 'late-mfa' }])
    state.restart()
    assert.deepEqual(events, ['restart'])
  } finally {
    step.close()
  }
})
