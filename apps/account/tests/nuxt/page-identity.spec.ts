import { required } from './support/assertions'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import { navigateTo, useAccount, useConfirmation } from '#imports'
import { AccountProfileEditor, EmailLinkConfirmation } from '#components'
import App from '~/app.vue'
import { backend } from './support/backend'
import { accountDetail, application, session } from './support/records'

/** 响应控制台 shell 和两个账号以及两个应用程序的读取操作 */
function serve() {
  backend.signInAdministrator()

  for (const uid of ['first1', 'second1'])
    backend.answer(`GET /admin/users/${uid}`, accountDetail(uid))

  for (const id of ['cu_first', 'cu_second']) {
    backend.answer(
      `GET /admin/clients/${id}`,
      application({ client_id: id, name: `Application ${id}` }),
    )
  }
}

it('opens the latest email link while an earlier inspection is outstanding', async () => {
  const first = Promise.withResolvers<unknown>()
  const info = { purpose: 'login', expires_at: '2030-01-02T00:00:00Z', request_id: '' }
  backend.sequence(
    'POST /auth/link/inspect',
    { status: 200, answer: first.promise },
    { status: 200, answer: { ...info, email: 'second@example.test' } },
  )

  // 在第二个链接打开后执行之前的检查
  const view = await mountSuspended(App, { route: '/link#token=first' })
  await vi.waitFor(() => {
    expect(backend.sent('POST /auth/link/inspect')).toHaveLength(1)
  })
  await navigateTo('/link#token=second')
  await vi.waitFor(() => {
    expect(backend.sent('POST /auth/link/inspect')).toHaveLength(2)
  })
  first.resolve({ ...info, email: 'first@example.test' })
  await flushPromises()
  await vi.waitFor(() => {
    expect(view.get('form strong').text()).toBe('second@example.test')
  })
  expect(backend.sent('POST /auth/link/inspect').map((call) => call.body)).toEqual([
    { token: 'first' },
    { token: 'second' },
  ])
  expect(view.vm.$router.currentRoute.value.hash).toBe('')

  // 仅能提交当前表单显示的链接
  backend.answer('POST /auth/link/complete', { mfa_required: true, challenge_id: 'second-step' })
  const confirmation = view.getComponent(EmailLinkConfirmation)
  await vi.waitFor(() => {
    expect(confirmation.get('form button').attributes('disabled')).toBeUndefined()
  })
  await confirmation.get('form').trigger('submit')
  await vi.waitFor(() => {
    expect(backend.sent('POST /auth/link/complete'), confirmation.text()).toHaveLength(1)
  })
  expect(backend.sent('POST /auth/link/complete')[0]?.body).toMatchObject({ token: 'second' })
})

describe('the profile editor', () => {
  it('loads a fresh editor when the signed-in account changes on the same page', async () => {
    backend.signInAdministrator()
    const view = await mountSuspended(App, { route: '/profile' })
    await flushPromises()
    const selector = 'form input[name="display_name"]'
    const original = view.get<HTMLInputElement>(selector)
    await original.setValue('Unsaved name')

    // 在第一个个人资料仍有未保存的编辑时更改会话
    const next = session('account')
    next.user = { ...required(next.user), uid: 'second1', display_name: 'Second account' }
    backend.answer('GET /auth/session', next)
    await useAccount().refresh()
    await flushPromises()
    const replacement = view.get<HTMLInputElement>(selector)
    expect(replacement.element).not.toBe(original.element)
    expect(replacement.element.value).toBe('Second account')
    expect(view.get('form button.btn-primary').attributes('disabled')).toBeDefined()
  })

  it('locks pending username edits and opens sign-in after the change is committed', async () => {
    backend.signInAdministrator()
    const pending = Promise.withResolvers<unknown>()
    backend.answer('PATCH /account/profile', pending.promise)
    const view = await mountSuspended(App, { route: '/profile' })
    await flushPromises()
    const editor = view.getComponent(AccountProfileEditor)
    await editor.get('input[name="username"]').setValue('updated')
    await editor.get('form').trigger('submit')
    await vi.waitFor(() => {
      expect(backend.sent('PATCH /account/profile'), editor.text()).toHaveLength(1)
    })
    expect(editor.get('fieldset').attributes('disabled')).toBeDefined()

    const current = session('account')
    pending.resolve({ user: { ...current.user, username: 'updated' }, login_required: true })
    await vi.waitFor(() => {
      expect(view.vm.$router.currentRoute.value.path).toBe('/login')
    })
    expect(view.vm.$router.currentRoute.value.query.next).toBe('/profile')
    expect(useConfirmation().pending.value).toBeFalsy()
  })
})

describe('a page whose address parameter changes', () => {
  it('keeps an edited application when the administrator declines a resource change', async () => {
    serve()
    const view = await mountSuspended(App, { route: '/admin/clients/cu_first' })
    await flushPromises()
    const name = view.get<HTMLInputElement>('[data-validation-field="name"]')
    await name.setValue('Local draft')

    // 拒绝资源变更，保持原路由的草案状态
    const changing = navigateTo('/admin/clients/cu_second')
    await vi.waitFor(() => {
      expect(useConfirmation().pending.value).toBeTruthy()
    })
    useConfirmation().answer(false)
    await changing
    expect(view.vm.$router.currentRoute.value.params.id).toBe('cu_first')
    expect(name.element.value).toBe('Local draft')
    expect(backend.sent('GET /admin/clients/cu_second')).toHaveLength(0)
    await name.setValue('Application cu_first')
  })

  it('is mounted anew for another account, which reads the account once', async () => {
    serve()
    const view = await mountSuspended(App, { route: '/admin/users/first1' })
    await flushPromises()
    const heading = view.get('h1')
    expect(heading.text()).toBe('Account first1')

    await navigateTo('/admin/users/second1')
    await flushPromises()
    expect(view.get('h1').text()).toBe('Account second1')
    expect(view.get('h1').element).not.toBe(heading.element)
    expect(backend.sent('GET /admin/users/second1')).toHaveLength(1)
    expect(backend.sent('GET /admin/users/first1')).toHaveLength(1)
  })

  it('is mounted anew for another application, which reads the application once', async () => {
    serve()
    const view = await mountSuspended(App, { route: '/admin/clients/cu_first' })
    await flushPromises()
    const heading = view.get('h1')
    expect(heading.text()).toBe('Application cu_first')

    await navigateTo('/admin/clients/cu_second')
    await flushPromises()
    expect(view.get('h1').text()).toBe('Application cu_second')
    expect(view.get('h1').element).not.toBe(heading.element)
    expect(backend.sent('GET /admin/clients/cu_second')).toHaveLength(1)
  })
})
