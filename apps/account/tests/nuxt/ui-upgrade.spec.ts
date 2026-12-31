import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import { ContactCodeField, LoginForm, OneTimeSecret, PasswordStrengthMeter } from '#components'
import Apps from '~/pages/apps.vue'
import Register from '~/pages/register.vue'
import Security from '~/pages/security.vue'
import Tokens from '~/pages/tokens.vue'
import Overview from '~/pages/index.vue'
import Profile from '~/pages/profile.vue'
import { session } from './support/records'
import { required } from './support/assertions'
import { backend } from './support/backend'

describe('login controls', () => {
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
    const input = view.get('input')
    const clipboardData = new DataTransfer()
    clipboardData.setData('text', '００４ ８２１')
    await input.trigger('paste', { clipboardData })

    expect(view.emitted('update:modelValue')?.at(-1)).toEqual(['004821'])
    await view.setProps({ modelValue: '004821' })
    const cells = view.findAll('.u406-g').map((node) => node.text())
    expect(cells).toEqual(['0', '0', '4', '8', '2', '1'])
    view.unmount()
  })
})

describe('account settings', () => {
  // 使用真实页面验证共享组件组合后的状态和提示
  it('shows live summary chips and 4-segment password strength meter on registration', async () => {
    backend.refuse('GET /auth/session', 401, 'authentication_required')
    const view = await mountSuspended(Register, { route: '/register' })
    await flushPromises()
    await view.get('input[autocomplete="nickname"]').setValue('Test User')
    await view.get('input[autocomplete="new-password"]').setValue('Strong-Pass-2026!')
    expect(view.findAll('.u063-chip').some((chip) => chip.text().includes('Test User'))).toBe(true)
    expect(view.findComponent(PasswordStrengthMeter).findAll('i')).toHaveLength(4)
    view.unmount()
  })

  it('explains token revocation and the remaining sign-in method when clearing a username', async () => {
    const account = session('account')
    const user = required(account.user)
    user.username = 'former_name'
    user.phone = null
    user.has_password = true
    backend.answer('GET /auth/session', account)
    const view = await mountSuspended(Profile, { route: '/profile' })
    await flushPromises()
    const name = view.get('input[name=username]')
    await name.setValue('')
    const warning = view.get('#profile-username-warning')
    expect(warning.text()).toContain('personal access tokens')
    expect(warning.text()).toContain('linked email')
    expect(warning.text()).not.toContain('new username')
    await name.setValue('new_name')
    expect(warning.text()).toContain('new username')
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

  it('shows the empty folder when no applications are linked', async () => {
    backend.signInAdministrator()
    backend.answer('GET /account/identities', { items: [], page: 1, page_size: 20, total: 0 })
    backend.answer('GET /account/apps', { items: [], page: 1, page_size: 20, total: 0 })
    const appsView = await mountSuspended(Apps, { route: '/apps' })
    await flushPromises()
    expect(appsView.find('.u440').exists()).toBe(true)
    appsView.unmount()
  })
})

describe('authentication feedback', () => {
  it('sanitises spaces and caps ContactCodeField at 6 characters while supporting tablist keyboard navigation', async () => {
    const codeView = await mountSuspended(ContactCodeField, {
      props: { modelValue: '', requested: true, cooldown: 0, notice: '' },
    })
    await codeView.get('input').setValue('123 456789')
    expect(codeView.emitted('update:modelValue')?.at(-1)).toEqual(['123456'])
    expect(codeView.get('input').element.checkValidity()).toBe(true)
    codeView.unmount()

    // 通过页面真实标签切换登录方式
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
})

describe('credential feedback', () => {
  it('requires confirmation before discarding an unsaved credential', async () => {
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
  })

  it('withholds strong ratings for repeated and invalid passwords', async () => {
    const meterView = await mountSuspended(PasswordStrengthMeter, {
      props: { password: 'Strong-Password-2026!', minLength: 8 },
    })
    const rating = meterView.get('[role=status]')
    expect(rating.text()).toContain('Strong')
    await meterView.setProps({ password: '1!'.repeat(8) })
    expect(rating.text()).toContain('Weak')
    await meterView.setProps({ password: '1!'.repeat(65) })
    expect(rating.text()).toBe('')
    await meterView.setProps({ password: '字'.repeat(43) })
    expect(rating.text()).toBe('')
    meterView.unmount()
  })

  it('normalises full-width digits in ContactCodeField and does not leak shaking state across LoginForm tabs', async () => {
    const codeView = await mountSuspended(ContactCodeField, {
      props: { modelValue: '', requested: true, cooldown: 0, notice: '' },
    })
    await codeView.get('input').setValue('１２３ ４５６')
    expect(codeView.emitted('update:modelValue')?.at(-1)).toEqual(['123456'])
    codeView.unmount()

    // 通过页面真实标签切换登录方式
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

/** 生成有固定排序的令牌记录，便于同时测试有效额度与撤销历史 */
function token(index: number, days = 30) {
  const live = index < 20
  return {
    id: `pat-${index}`,
    name: `Deploy ${index}`,
    usable: live,
    created_at: new Date(Date.now() - (index + 1) * 86400000).toISOString(),
    expires_at: new Date(Date.now() + days * 86400000).toISOString(),
    last_used_at: null,
    rotated_at: null,
    revoked_at: live ? null : new Date().toISOString(),
  }
}

describe('personal token inventory', () => {
  it('filters all pages before pagination and respects the active quota across history pages', async () => {
    backend.signInAdministrator()
    const records = Array.from({ length: 26 }, (_, i) => token(i))
    backend.answer('GET /account/personal-tokens', ({ query }) => {
      const page = Number(query.page)
      return {
        page,
        page_size: 25,
        total: records.length,
        items: records.slice((page - 1) * 25, page * 25),
      }
    })
    const view = await mountSuspended(Tokens, { route: '/tokens' })
    await flushPromises()
    expect(view.text()).toContain('20 / 20')
    const create = view.get<HTMLButtonElement>('[data-open-create-token]')
    expect(create.element.disabled).toBe(true)
    expect(view.findAll('article')).toHaveLength(25)

    // 末页记录可从首页查到，切换状态时不必重复下载
    const search = view.get('input[type=search]')
    await search.setValue('Deploy 25')
    await flushPromises()
    expect(view.findAll('article')).toHaveLength(1)
    expect(view.get('article').text()).toContain('Deploy 25')
    const requests = backend.sent('GET /account/personal-tokens').length
    await search.setValue('')
    await view.get('[role=group] button:last-child').trigger('click')
    await flushPromises()
    expect(view.findAll('article')).toHaveLength(6)
    expect(backend.sent('GET /account/personal-tokens')).toHaveLength(requests)
    expect(create.element.disabled).toBe(true)
    view.unmount()
  })

  it('shows the earliest active expiry and counts the other upcoming tokens', async () => {
    backend.signInAdministrator()
    const page = { page: 1, page_size: 25, total: 0, items: [] }
    backend.answer('GET /account/apps', page)
    backend.answer('GET /account/sessions', page)
    backend.answer('GET /account/passkeys', { passkeys: [] })
    backend.answer('GET /account/personal-tokens', {
      ...page,
      total: 4,
      items: [token(0, 12), token(1, 1), token(2), token(20, 0.5)],
    })
    const view = await mountSuspended(Overview, { route: '/' })
    await flushPromises()
    expect(view.text()).toContain('Deploy 1')
    expect(view.text()).not.toContain('Deploy 0')
    expect(view.text()).toContain('Another 1')
    view.unmount()
  })
})
