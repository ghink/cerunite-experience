import { required } from './support/assertions'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useTheme } from '#imports'
import { ApplicationBrandingSection, ReadState } from '#components'
import ApplicationEditor from '~/components/ApplicationEditor.vue'
import { backend } from './support/backend'
import { application } from './support/records'

const destinations = vi.hoisted(() => [] as unknown[])
mockNuxtImport('navigateTo', () => (destination: unknown) => {
  destinations.push(destination)
  return Promise.resolve()
})

const stored = application()
const read = `GET /admin/clients/${stored.client_id}`
const section = '[role="tab"][aria-selected="true"]'
const saveControl = 'form[novalidate] > .sticky button.btn-primary'

/** 将存储在文档中的应用编辑器挂载到文档中，并等待其读取 */
async function edit(tab: string, record = stored) {
  backend.signInAdministrator()
  backend.answer(read, record)
  const route = `/admin/clients/${stored.client_id}?tab=${tab}`
  const props = { clientId: stored.client_id }
  const view = await mountSuspended(ApplicationEditor, { props, route, attachTo: document.body })
  await flushPromises()
  return view
}

beforeEach(() => destinations.splice(0))

describe('the application editor', () => {
  it('previews both logo backgrounds and falls back when the dark logo is removed', async () => {
    const theme = useTheme()
    const preference = theme.preference.value
    const branding = {
      ...stored.branding,
      logo_url: 'https://app.example.test/logo.svg',
      dark_logo_url: 'https://app.example.test/logo-white.svg',
    }
    try {
      theme.setPreference('dark')
      const view = await edit('branding', { ...stored, branding })
      const preview = view.getComponent(ApplicationBrandingSection)
      expect(preview.get('h3 img').attributes('src')).toBe(branding.dark_logo_url)
      expect(preview.get('[data-theme="cerunite"] img').attributes('src')).toBe(branding.logo_url)
      await preview.get('[data-validation-field="branding.dark_logo_url"]').setValue('')
      expect(preview.get('h3 img').attributes('src')).toBe(branding.logo_url)
    } finally {
      theme.setPreference(preference)
    }
  })

  it('reads the mini-program inventory only after opening its section', async () => {
    const inventory = `${read}/mini-programs`
    backend.answer(inventory, { items: [], providers: [] })
    const view = await edit('settings', { ...stored, application_type: 'wechat_mini' })
    expect(backend.sent(inventory)).toEqual([])
    await view.get('[role="tab"][id$="-tab-mini"]').trigger('click')
    await flushPromises()
    expect(backend.sent(inventory)).toHaveLength(1)
  })

  it('defers delivery reads until its messaging section opens', async () => {
    const settings = 'GET /admin/settings'
    const connectors = 'GET /admin/connectors'
    backend.refuse(settings, 503, 'service_unavailable')
    backend.refuse(connectors, 503, 'service_unavailable')
    const view = await edit('settings')
    expect(backend.sent(settings)).toEqual([])
    expect(backend.sent(connectors)).toEqual([])

    await view.get('[role="tab"][id$="-tab-messaging"]').trigger('click')
    await flushPromises()
    expect(backend.sent(settings)).toHaveLength(1)
    expect(backend.sent(connectors)).toHaveLength(1)
  })

  it('offers to save only once a setting differs from the stored application', async () => {
    const view = await edit('settings')
    const save = view.get(saveControl)
    expect(save.attributes('disabled')).toBeDefined()

    await view.get('[data-validation-field="name"]').setValue('Renamed application')
    expect(save.attributes('disabled')).toBeUndefined()
    await view.get('[data-validation-field="name"]').setValue(stored.name)
    expect(save.attributes('disabled')).toBeDefined()
  })

  it('opens the section of a setting the form rejects and moves focus to that setting', async () => {
    const view = await edit('security')
    const name = view.get<HTMLInputElement>('[data-validation-field="name"]')
    expect(required(name.element.closest('section')).style.display).toBe('none')
    const opened = view.get(section).text()

    // 名称是必需的，当另一个名称处于打开状态时，当前名称会被隐藏
    await name.setValue('')
    await view.get('form[novalidate]').trigger('submit')
    await flushPromises()
    expect(view.get(section).text()).not.toBe(opened)
    expect(required(name.element.closest('section')).style.display).toBe('')
    expect(name.attributes('aria-invalid')).toBe('true')
    expect(document.activeElement).toBe(name.element)
    expect(backend.sent(`PATCH /admin/clients/${stored.client_id}`)).toEqual([])
  })

  it('sends only the changed setting and adopts the saved application', async () => {
    const view = await edit('settings')
    const form = view.get('form[novalidate]')
    const patch = `PATCH /admin/clients/${stored.client_id}`
    await form.trigger('submit')
    await flushPromises()
    expect(backend.sent(patch)).toHaveLength(0)

    const renamed = { ...stored, name: 'Renamed application' }
    backend.answer(patch, renamed)
    await view.get('[data-validation-field="name"]').setValue(renamed.name)
    await form.trigger('submit')
    await flushPromises()
    const [request] = backend.sent(patch)
    expect(required(request).body).toEqual({
      name: renamed.name,
      expected_revision: stored.revision,
    })
    expect(view.get('h1').text()).toBe(renamed.name)
    expect(view.get(saveControl).attributes('disabled')).toBeDefined()
    await form.trigger('submit')
    await flushPromises()
    expect(backend.sent(patch)).toHaveLength(1)
  })

  it('shows a failed read with a retry in place of an empty editor', async () => {
    backend.signInAdministrator()
    backend.refuse(read, 503, 'service_unavailable')
    const props = { clientId: stored.client_id }
    const view = await mountSuspended(ApplicationEditor, { props, route: '/admin/clients' })
    await flushPromises()
    expect(view.find('form[novalidate]').exists()).toBe(false)
    expect(view.get('[role="alert"]').text()).not.toBe('')

    backend.answer(read, stored)
    await view.getComponent(ReadState).get('button').trigger('click')
    await flushPromises()
    expect(view.get<HTMLInputElement>('[data-validation-field="name"]').element.value).toBe(
      stored.name,
    )
    expect(view.find('[role="alert"]').exists()).toBe(false)
    expect(view.get(saveControl).attributes('disabled')).toBeDefined()
    expect(backend.sent(read)).toHaveLength(2)
  })
})

describe('registering an application', () => {
  it('keeps the secret on screen and opens the application only once the secret is acknowledged', async () => {
    backend.signInAdministrator()
    const created = application({
      client_id: 'cu_bsp8mch3p9va',
      name: 'Service',
      kind: 'confidential',
      application_type: 'traditional_web',
      allow_without_pkce: true,
    })
    backend.answer('POST /admin/clients', { ...created, client_secret: 'issued-once-secret' })
    const view = await mountSuspended(ApplicationEditor, { route: '/admin/clients/new' })
    await flushPromises()

    await view.get('[data-validation-field="application_type"]').setValue('traditional_web')
    await view.get('[data-validation-field="name"]').setValue(created.name)
    await view.get('[data-validation-field="redirect_uris"]').setValue(created.redirect_uris[0])
    await view.get('form[novalidate]').trigger('submit')
    await flushPromises()

    const [request] = backend.sent('POST /admin/clients')
    expect(required(request).body).toMatchObject({ name: 'Service', kind: 'confidential' })
    const secret = view.get<HTMLInputElement>('.one-time-secret input')
    expect([secret.element.value, secret.attributes('type')]).toEqual([
      'issued-once-secret',
      'password',
    ])
    expect(view.find('form[novalidate]').exists()).toBe(false)
    expect(destinations).toEqual([])

    await view.get('.one-time-secret button.btn-ghost').trigger('click')
    await flushPromises()
    expect(view.find('.one-time-secret').exists()).toBe(true)
    await view.get('.one-time-secret [data-confirm-close]').trigger('click')
    await flushPromises()
    expect(view.find('.one-time-secret').exists()).toBe(false)
    expect(destinations).toEqual(['/admin/clients/cu_bsp8mch3p9va'])
  })
})
