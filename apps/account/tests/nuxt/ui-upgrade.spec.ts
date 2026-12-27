import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import { ContactCodeField, LoginForm, OneTimeSecret, PasswordStrengthMeter } from '#components'
import Apps from '~/pages/apps.vue'
import Register from '~/pages/register.vue'
import Security from '~/pages/security.vue'
import Tokens from '~/pages/tokens.vue'
import { backend } from './support/backend'

describe('upgraded user portal UI/UX', () => {
  it('switches login modes via underline tabs and toggles password visibility', async () => {
    const view = await mountSuspended(LoginForm, {
      route: '/login',
      props: {
        identifier: 'person@example.test',
        delivery: { email: { login: true }, sms: {} },
        /** 跳过人工验证 */
        captcha: () => Promise.resolve(undefined),
        /** 忽略完成回调 */
        complete: () => Promise.resolve(),
      },
    })
    const tabs = view.findAll('[role="tab"]')
    expect(tabs).toHaveLength(2)
    expect(tabs[0]?.attributes('aria-selected')).toBe('true')

    const eye = view.get('.u403-eye')
    expect(view.get('input[autocomplete="current-password"]').attributes('type')).toBe('password')
    await eye.trigger('click')
    expect(view.get('input[autocomplete="current-password"]').attributes('type')).toBe('text')

    await tabs[1]?.trigger('click')
    expect(tabs[1]?.attributes('aria-selected')).toBe('true')
    expect(view.findComponent(ContactCodeField).exists()).toBe(true)
    expect(view.findAll('.u406-b')).toHaveLength(6)
    view.unmount()
  })

  it('preserves leading zeros when pasting into the 6-box verification code field', async () => {
    const view = await mountSuspended(ContactCodeField, {
      props: {
        modelValue: '',
        requested: true,
        cooldown: 0,
        notice: '',
      },
    })
    await view.get('input').setValue('004821')
    expect(view.emitted('update:modelValue')?.at(-1)).toEqual(['004821'])
    await view.setProps({ modelValue: '004821' })
    const cells = view.findAll('.u406-g').map((node) => node.text())
    expect(cells).toEqual(['0', '0', '4', '8', '2', '1'])
    view.unmount()
  })

  it('shows live summary chips and 4-segment password strength meter on registration', async () => {
    backend.refuse('GET /auth/session', 401, 'authentication_required')
    const view = await mountSuspended(Register, { route: '/register' })
    await flushPromises()
    await view.get('input[autocomplete="nickname"]').setValue('Lin Zhiyuan')
    await view.get('input[autocomplete="new-password"]').setValue('Strong-Pass-2026!')
    expect(view.findAll('.u063-chip').some((chip) => chip.text().includes('Lin Zhiyuan'))).toBe(
      true,
    )
    expect(view.findComponent(PasswordStrengthMeter).findAll('i')).toHaveLength(4)
    view.unmount()
  })

  it('organises security settings into three clear groups with collapsed password editor', async () => {
    backend.signInAdministrator()
    backend.answer('GET /account/passkeys', { passkeys: [] })
    backend.answer('GET /account/deletion-request', { request: null })
    const view = await mountSuspended(Security, { route: '/security' })
    await flushPromises()
    expect(view.find('#security-group-signin-heading').exists()).toBe(true)
    expect(view.find('#security-group-recovery-heading').exists()).toBe(true)
    expect(view.find('#security-group-danger-heading').exists()).toBe(true)
    expect(view.get('details').attributes('open')).toBeUndefined()
    view.unmount()
  })

  it('shows list-first personal access tokens with quota badge, filters, and empty folder state on apps', async () => {
    backend.signInAdministrator()
    backend.answer('GET /account/personal-tokens', {
      items: [
        {
          id: 'pat_1',
          name: 'CI Deploy Token',
          usable: true,
          created_at: '2026-11-10T00:00:00Z',
          expires_at: '2027-02-08T00:00:00Z',
          last_used_at: null,
          rotated_at: null,
          revoked_at: null,
        },
        {
          id: 'pat_2',
          name: 'Legacy CLI',
          usable: false,
          revoked_at: '2026-10-01T00:00:00Z',
          created_at: '2026-08-01T00:00:00Z',
          expires_at: '2026-11-01T00:00:00Z',
          last_used_at: null,
          rotated_at: null,
        },
      ],
      page: 1,
      page_size: 20,
      total: 2,
    })
    const tokensView = await mountSuspended(Tokens, { route: '/tokens' })
    await flushPromises()
    expect(tokensView.text()).toContain('1 / 20')
    expect(tokensView.findAll('article')).toHaveLength(2)
    await tokensView.get('input[type="search"]').setValue('CI Deploy')
    expect(tokensView.findAll('article')).toHaveLength(1)
    tokensView.unmount()

    backend.answer('GET /account/identities', { items: [], page: 1, page_size: 20, total: 0 })
    backend.answer('GET /account/apps', { items: [], page: 1, page_size: 20, total: 0 })
    const appsView = await mountSuspended(Apps, { route: '/apps' })
    await flushPromises()
    expect(appsView.find('.u440').exists()).toBe(true)
    appsView.unmount()
  })

  it('sanitises spaces and caps ContactCodeField at 6 characters while supporting tablist keyboard navigation', async () => {
    const codeView = await mountSuspended(ContactCodeField, {
      props: { modelValue: '', requested: true, cooldown: 0, notice: '' },
    })
    await codeView.get('input').setValue('123 456789')
    expect(codeView.emitted('update:modelValue')?.at(-1)).toEqual(['123456'])
    expect(codeView.get('input').attributes('maxlength')).toBe('6')
    codeView.unmount()

    const loginView = await mountSuspended(LoginForm, {
      route: '/login',
      props: {
        identifier: 'person@example.test',
        delivery: { email: { login: true }, sms: {} },
        /** 跳过人工验证 */
        captcha: () => Promise.resolve(undefined),
        /** 忽略完成回调 */
        complete: () => Promise.resolve(),
      },
    })
    const tabs = loginView.findAll('[role="tab"]')
    expect(tabs[0]?.attributes('tabindex')).toBe('0')
    expect(tabs[1]?.attributes('tabindex')).toBe('-1')
    expect(tabs[0]?.attributes('aria-controls')).toBeTruthy()
    await loginView.get('[role="tablist"]').trigger('keydown', { key: 'ArrowRight' })
    expect(tabs[1]?.attributes('aria-selected')).toBe('true')
    expect(tabs[1]?.attributes('tabindex')).toBe('0')
    loginView.unmount()
  })

  it('requires confirmation before discarding an unsaved OneTimeSecret and announces password strength text', async () => {
    const secretView = await mountSuspended(OneTimeSecret, {
      props: {
        value: 'pat_live_secret_123456',
        title: 'Save token',
        hint: 'Shown once',
        label: 'Token',
      },
    })
    await secretView.get('button.btn-ghost').trigger('click')
    expect(secretView.emitted('acknowledged')).toBeUndefined()
    expect(secretView.find('[data-confirm-close]').exists()).toBe(true)
    // 再次双击「已保存，关闭」不得跳过二次确认
    await secretView.get('button.btn-ghost').trigger('click')
    expect(secretView.emitted('acknowledged')).toBeUndefined()
    await secretView.get('[data-confirm-close]').trigger('click')
    expect(secretView.emitted('acknowledged')).toHaveLength(1)
    secretView.unmount()

    const meterView = await mountSuspended(PasswordStrengthMeter, {
      props: { password: 'Strong-Password-2026!', minLength: 8 },
    })
    expect(meterView.find('[role="status"]').text()).not.toBe('')
    meterView.unmount()
  })

  it('normalises fullwidth digits in ContactCodeField and does not leak shaking state across LoginForm tabs', async () => {
    const codeView = await mountSuspended(ContactCodeField, {
      props: { modelValue: '', requested: true, cooldown: 0, notice: '' },
    })
    await codeView.get('input').setValue('１２３ ４５６')
    expect(codeView.emitted('update:modelValue')?.at(-1)).toEqual(['123456'])
    codeView.unmount()

    const loginView = await mountSuspended(LoginForm, {
      route: '/login',
      props: {
        identifier: 'person@example.test',
        preference: 'code',
        delivery: { email: { login: true }, sms: {} },
        /** 跳过人工验证 */
        captcha: () => Promise.resolve(undefined),
        /** 忽略完成回调 */
        complete: () => Promise.resolve(),
      },
    })
    await loginView.get('form').trigger('submit')
    await flushPromises()
    await loginView.findAll('[role="tab"]')[0]?.trigger('click')
    await flushPromises()
    expect(loginView.get('.u403-pw-wrap').classes()).not.toContain('is-shake')
    loginView.unmount()
  })
})
