import { required } from './support/assertions'
import { usePublicConfig } from '#imports'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import type { MessageDeliveryAvailability } from '@cerunite/sdk/api'
import { flushPromises } from '@vue/test-utils'
import { describe, expect, it, onTestFinished } from 'vitest'
import { ContactCodeField, IdentifierInput, LoginForm, SecondFactorStep } from '#components'
import SignIn from '~/pages/login.vue'
import Register from '~/pages/register.vue'
import Reset from '~/pages/reset.vue'
import { backend } from './support/backend'
import { application, publicConfig, session } from './support/records'

/** 为没有会话的访客挂载登录页面，并等待其数据读取 */
async function open(route = '/login') {
  backend.refuse('GET /auth/session', 401, 'authentication_required')
  const view = await mountSuspended(SignIn, { route })
  await flushPromises()
  return view
}

/** 在登录表单中输入账号标识符 */
async function identify(view: Awaited<ReturnType<typeof open>>, identifier: string) {
  await view.getComponent(IdentifierInput).get('input').setValue(identifier)
}

/** 使用应用所宣传的投递路由，通过应用开启注册或密码重置功能 */
async function openContactInteraction(
  purpose: 'register' | 'reset',
  delivery: MessageDeliveryAvailability,
) {
  backend.refuse('GET /auth/session', 401, 'authentication_required')
  const request = 'r'.repeat(43)
  const { client_id, name, name_i18n, branding } = application()
  backend.answer(`GET /oidc/interaction/${request}`, {
    client: { client_id, name, name_i18n, branding },
    authenticated: false,
    reauthenticate: false,
    mfa_required: false,
    scopes: ['openid'],
    message_delivery: delivery,
  })
  const page = purpose === 'register' ? Register : Reset
  const view = await mountSuspended(page, { route: `/${purpose}?request=${request}` })
  await flushPromises()
  return view
}

describe('bound sign-in hints', () => {
  it.each(['untouched', 'cleared'])(
    'respects the %s identifier field when the hint arrives',
    async (state) => {
      const id = 'h'.repeat(43)
      const reply = Promise.withResolvers<unknown>()
      backend.answer(`GET /oidc/interaction/${id}`, () => reply.promise)
      const view = await open(`/login?request=${id}`)
      const field = view.getComponent(IdentifierInput).get<HTMLInputElement>('input')
      if (state === 'cleared') {
        await field.setValue('my-account')
        await field.setValue('')
      }

      const { client_id, name, name_i18n, branding } = application()
      reply.resolve({
        client: { client_id, name, name_i18n, branding },
        scopes: ['openid'],
        authenticated: false,
        reauthenticate: true,
        mfa_required: false,
        login_hint: 'suggested@example.test',
      })
      await flushPromises()
      expect(field.element.value).toBe(state === 'untouched' ? 'suggested@example.test' : '')
      await field.setValue('my-choice')
      expect(field.element.value).toBe('my-choice')
    },
  )
})

describe('the sign-in page', () => {
  it('withdraws the code controls when the available login routes change', async () => {
    const view = await mountSuspended(LoginForm, {
      route: '/login',
      props: {
        identifier: 'person@example.test',
        delivery: { email: { login: true }, sms: {} },
        /** 提供无需人工验证的登录步骤 */
        captcha: () => Promise.resolve(undefined),
        /** 完成测试数据登录 */
        complete: () => Promise.resolve(),
      },
    })
    await view.get('[role=tab][aria-selected="false"]').trigger('click')
    expect(view.findComponent(ContactCodeField).exists()).toBe(true)
    await view.setProps({ preference: 'code', delivery: { email: {}, sms: {} } })
    expect(view.find('[role=tablist]').exists()).toBe(false)
    expect(view.findComponent(ContactCodeField).exists()).toBe(false)
    expect(view.find('input[type="password"]').exists()).toBe(true)
  })

  it('asks for the second factor in place of the password once the password is accepted', async () => {
    const view = await open()
    backend.answer('POST /auth/login', { challenge_id: 'pending-challenge', mfa_required: true })
    await identify(view, 'person@example.test')
    await view.get('input[type="password"]').setValue('Correct-horse-2026!')
    await view.getComponent(LoginForm).get('form').trigger('submit')
    await flushPromises()

    // 密码验证方式将被第二步验证因素所取代
    expect(view.findComponent(LoginForm).exists()).toBe(false)
    const step = view.getComponent(SecondFactorStep)
    expect(step.get('input').attributes('autocomplete')).toBe('one-time-code')
    expect(required(backend.sent('POST /auth/login')[0]).body).toMatchObject({
      identifier: 'person@example.test',
      password: 'Correct-horse-2026!',
    })
  })

  it('keeps the notice of a sent code inside the form and holds the next request back', async () => {
    const view = await open()
    backend.answer('POST /auth/code', { challenge_id: 'sent-challenge' })
    await view.get('[role=tab][aria-selected="false"]').trigger('click')
    await identify(view, 'person@example.test')
    const field = view.getComponent(ContactCodeField)
    expect(field.get('input').attributes('required')).toBeUndefined()

    await field.get('button').trigger('click')
    await flushPromises()
    expect(backend.sent('POST /auth/code')).toHaveLength(1)
    expect(field.get('[role="status"]').text()).not.toBe('')
    expect(field.get('button').attributes('disabled')).toBeDefined()
    expect(field.get('input').attributes('required')).toBeDefined()
  })

  it('names a refused password beside the form and keeps the entered identifier', async () => {
    const view = await open()
    backend.refuse('POST /auth/login', 401, 'authentication_denied')
    await identify(view, 'person@example.test')
    await view.get('input[type="password"]').setValue('Wrong-password-2026!')
    await view.getComponent(LoginForm).get('form').trigger('submit')
    await flushPromises()

    expect(view.getComponent(LoginForm).get('[role="alert"]').text()).not.toBe('')
    const identifier = view.getComponent(IdentifierInput).get<HTMLInputElement>('input')
    expect(identifier.element.value).toBe('person@example.test')
  })

  it('locks the sign-in controls until the submitted request settles', async () => {
    const view = await open()
    const reply = Promise.withResolvers<{ challenge_id: string; mfa_required: boolean }>()
    backend.answer('POST /auth/login', () => reply.promise)
    await identify(view, 'person@example.test')
    await view.get('input[type="password"]').setValue('Correct-horse-2026!')
    await view.getComponent(LoginForm).get('form').trigger('submit')
    await flushPromises()
    for (const control of [
      view.getComponent(IdentifierInput).get('input'),
      view.get('[role=tab][aria-selected="false"]'),
    ])
      expect(control.element.closest('fieldset[disabled]')).toBeTruthy()
    reply.resolve({ challenge_id: 'pending-challenge', mfa_required: true })
    await flushPromises()
    expect(view.findComponent(SecondFactorStep).exists()).toBe(true)
  })

  it('retries the session after an accepted second factor without requesting another code', async () => {
    const view = await open()
    backend.answer('POST /auth/login', { challenge_id: 'pending-challenge', mfa_required: true })
    await identify(view, 'person@example.test')
    await view.get('input[type="password"]').setValue('Correct-horse-2026!')
    await view.getComponent(LoginForm).get('form').trigger('submit')
    await flushPromises()

    backend.answer('POST /auth/mfa', { user: session('account').user })
    backend.refuse('GET /auth/session', 503, 'database_unavailable')
    const step = view.getComponent(SecondFactorStep)
    await step.get('input').setValue('123456')
    await step.get('form').trigger('submit')
    await flushPromises()
    expect(view.findComponent(SecondFactorStep).exists()).toBe(false)
    expect(view.get('[role="alert"]').text()).not.toBe('')

    const reads = backend.sent('GET /auth/session').length
    await view.get('form').trigger('submit')
    await flushPromises()
    expect(backend.sent('GET /auth/session')).toHaveLength(reads + 1)
    expect(backend.sent('POST /auth/mfa')).toHaveLength(1)
  })
})

describe('preferred sign-in method', () => {
  it.each([
    { channel: 'email', identifier: 'person@example.test' },
    { channel: 'sms', identifier: '+12025550112' },
  ] as const)(
    'signs in by $channel code first and continues to MFA without a password',
    async ({ channel, identifier }) => {
      backend.answer('GET /public/config', {
        ...publicConfig(),
        login_preference: 'code',
        message_delivery: {
          email: { login: channel === 'email' },
          sms: { login: channel === 'sms' },
        },
      })
      backend.answer('POST /auth/code', { challenge_id: 'delivery' })
      backend.answer('POST /auth/code/login', { challenge_id: 'second-factor', mfa_required: true })

      const view = await open()
      const config = await view.vm.$nuxt.runWithContext(usePublicConfig)
      // 每个场景都重新读取其首选方式，并在结束时恢复共享 Nuxt 实例的默认配置
      onTestFinished(async () => {
        backend.answer('GET /public/config', publicConfig())
        await config.read(true)
      })
      await config.read(true)
      await flushPromises()
      expect(view.find('input[type=password]').exists()).toBe(false)

      // 两种方式可往返切换，验证码入口不保留密码输入框
      const tabs = view.getComponent(LoginForm).findAll('[role=tab]')
      expect(required(tabs[1]).text()).toBe(channel === 'sms' ? 'SMS code' : 'Code / email link')
      await required(tabs[0]).trigger('click')
      await view.get('input[type=password]').setValue('discarded-password')
      await required(tabs[1]).trigger('click')
      expect(view.find('input[type=password]').exists()).toBe(false)

      // 通过真实 SDK 提交验证码，二次验证沿用密码登录的后续步骤
      await identify(view, identifier)
      const field = view.getComponent(ContactCodeField)
      await field.get('button').trigger('click')
      await flushPromises()
      // 即使绕过浏览器的原生表单检查，也不能发送残缺的验证码
      await field.get('input').setValue('abc123')
      expect(field.get('input').element.checkValidity()).toBe(false)
      await view.getComponent(LoginForm).get('form').trigger('submit')
      await flushPromises()
      expect(backend.sent('POST /auth/code/login')).toHaveLength(0)

      await field.get('input').setValue('123456')
      await view.getComponent(LoginForm).get('form').trigger('submit')
      await flushPromises()

      expect(required(backend.sent('POST /auth/code')[0]).body).toMatchObject({
        identifier,
        purpose: 'login',
      })
      expect(required(backend.sent('POST /auth/code/login')[0]).body).toEqual({
        challenge_id: 'delivery',
        code: '123456',
      })
      expect(backend.sent('POST /auth/login')).toHaveLength(0)
      expect(view.findComponent(SecondFactorStep).exists()).toBe(true)
    },
  )
})

describe('verification code delivery routes', () => {
  it.each([
    { purpose: 'register', contact: 'person@example.test', other: '+12025550112' },
    { purpose: 'reset', contact: '+12025550112', other: 'person@example.test' },
  ] as const)(
    'offers only the application delivery route for $purpose',
    async ({ purpose, contact, other }) => {
      const view = await openContactInteraction(purpose, {
        email: { register: true },
        sms: { reset: true },
      })
      const input = view.getComponent(IdentifierInput).get('input')
      const send = view.getComponent(ContactCodeField).get('button')
      await input.setValue(other)
      expect(send.attributes('disabled')).toBeDefined()
      await input.setValue(contact)
      expect(send.attributes('disabled')).toBeUndefined()
    },
  )

  it.each(['register', 'reset'] as const)(
    'explains when %s has no delivery route',
    async (purpose) => {
      const view = await openContactInteraction(purpose, { email: { login: true }, sms: {} })
      expect(view.findComponent(ContactCodeField).exists()).toBe(false)
      expect(view.get('[role="status"].panel').text()).not.toBe('')
    },
  )
})

describe('verified contact changes', () => {
  it.each([
    { page: Register, route: '/register', operation: 'POST /auth/register' },
    { page: Reset, route: '/reset', operation: 'POST /auth/reset' },
  ])(
    'locks the contact on $route only while the final change is submitted',
    async ({ page, route, operation }) => {
      backend.refuse('GET /auth/session', 401, 'authentication_required')
      const view = await mountSuspended(page, { route })
      const contact = view.getComponent(IdentifierInput).get('input')
      await contact.setValue('person@example.test')
      const delivery = Promise.withResolvers<{ challenge_id: string }>()
      backend.answer('POST /auth/code', () => delivery.promise)
      const field = view.getComponent(ContactCodeField)
      await field.get('button').trigger('click')
      await flushPromises()
      expect(backend.sent('POST /auth/code')).toHaveLength(1)
      expect(contact.element.closest('fieldset[disabled]')).toBeNull()
      delivery.resolve({ challenge_id: 'verified-contact' })
      await flushPromises()

      const submission = Promise.withResolvers<unknown>()
      backend.answer(operation, () => submission.promise)
      await field.get('input').setValue('123456')
      await view.get('input[type="password"]').setValue('Correct-horse-2026!')
      await view.get('form').trigger('submit')
      await flushPromises()
      expect(backend.sent(operation)).toHaveLength(1)
      expect(contact.element.closest('fieldset[disabled]')).toBeTruthy()
      submission.reject(new TypeError('connection interrupted'))
      await flushPromises()
      expect(contact.element.closest('fieldset[disabled]')).toBeNull()
    },
  )
})
