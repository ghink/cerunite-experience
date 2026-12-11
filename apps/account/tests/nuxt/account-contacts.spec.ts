import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { expect, it } from 'vitest'
import Profile from '~/pages/profile.vue'
import Security from '~/pages/security.vue'
import MailTemplatesEditor from '../../../../layers/ui/app/components/MailTemplatesEditor.vue'
import { backend } from './support/backend'
import { required } from './support/assertions'

for (const [name, page, path] of [
  ['profile', Profile, '/profile'],
  ['security', Security, '/security'],
] as const) {
  it(`offers verified contact changes on the ${name} page`, async () => {
    backend.signInAdministrator()
    backend.answer('GET /account/passkeys', { passkeys: [] })
    backend.answer('GET /account/deletion-request', { request: null })
    backend.answer('POST /account/contact/code', { challenge_id: 'contact-proof' })
    const view = await mountSuspended(page, { route: path })
    await flushPromises()
    const panel = view.get('#contacts')
    const actions = panel.findAll('dl button')
    expect(actions).toHaveLength(2)

    // 在当前页面向新邮箱发送验证码，再切到手机验证以清除旧凭据
    await required(actions[0]).trigger('click')
    await panel.get('input[type="email"]').setValue('person@example.test')
    await panel.get('form button[type="button"]').trigger('click')
    await flushPromises()
    expect(backend.sent('POST /account/contact/code').at(-1)?.body).toEqual({
      identifier: 'person@example.test',
    })
    expect(panel.text()).toContain('person@example.test')
    await required(actions[1]).trigger('click')
    expect(panel.find('input[type="email"]').exists()).toBe(false)
    expect(panel.get('input[autocomplete="one-time-code"]').element).toHaveProperty('value', '')
    expect(panel.get('button[type="submit"]').attributes('disabled')).toBeDefined()
    view.unmount()
  })
}

it('previews the HTML email in an isolated frame with sample values', async () => {
  const view = await mountSuspended(MailTemplatesEditor, {
    props: {
      modelValue: { en: { subject: 'Check', body: '{{code}}', html: '<strong>{{code}}</strong>' } },
      locale: 'en',
      prefix: 'code_mail_templates',
    },
  })
  const details = view.get('details')
  details.element.open = true
  await details.trigger('toggle')
  const frame = view.get('iframe')
  expect(frame.attributes('sandbox')).toBe('')
  expect(frame.attributes('srcdoc')).toContain('<strong>123456</strong>')
  expect(frame.attributes('srcdoc')).toContain("default-src 'none'")
  view.unmount()
})
