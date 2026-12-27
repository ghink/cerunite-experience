import { required } from './support/assertions'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import RecoveryCodeRegeneration from '~/components/RecoveryCodeRegeneration.vue'
import TotpDisable from '~/components/TotpDisable.vue'
import Security from '~/pages/security.vue'
import { backend } from './support/backend'

const codes = ['recovery-code-one', 'recovery-code-two', 'recovery-code-three']

/** 安装使用两步验证的账号的安全页面，并等待其读取数据 */
async function open() {
  backend.signInAdministrator()
  backend.answer('GET /account/passkeys', { passkeys: [] })
  backend.answer('GET /account/deletion-request', { request: null })
  const view = await mountSuspended(Security, { route: '/security' })
  await flushPromises()
  return view
}

describe('the security page', () => {
  it('isolates one-time codes when editing and cancelling a form', async () => {
    const view = await open()
    const disabling = view.getComponent(TotpDisable)
    const renewal = view.getComponent(RecoveryCodeRegeneration)
    await disabling.get('button').trigger('click')
    await flushPromises()

    // 输入表单中的代码不得出现在另一个表单中
    await disabling.get('input').setValue('111111')
    expect(renewal.get<HTMLInputElement>('input').element.value).toBe('')
    await renewal.get('input').setValue('222222')
    expect(disabling.get<HTMLInputElement>('input').element.value).toBe('111111')

    await disabling.get('form button[type="button"]').trigger('click')
    expect(disabling.find('form').exists()).toBe(false)
    expect(renewal.get<HTMLInputElement>('input').element.value).toBe('222222')
    await disabling.get('button').trigger('click')
    expect(disabling.get<HTMLInputElement>('input').element.value).toBe('')
  })

  it('states what turning two-step verification off ends before the code can be submitted', async () => {
    const view = await open()
    const disabling = view.getComponent(TotpDisable)
    expect(disabling.find('form').exists()).toBe(false)
    await disabling.get('button').trigger('click')
    await flushPromises()

    const described = required(disabling.get('input').attributes('aria-describedby'))
    expect(disabling.get(`#${described}`).text()).not.toBe('')
    expect(backend.sent('POST /account/totp/disable')).toEqual([])
  })

  it('keeps new recovery codes on screen and refuses another set until they are acknowledged', async () => {
    const view = await open()
    backend.answer('POST /account/recovery-codes', { recovery_codes: codes })
    const renewal = view.getComponent(RecoveryCodeRegeneration)
    await renewal.get('input').setValue('222222')
    await renewal.get('form').trigger('submit')
    await flushPromises()

    /** 在发放恢复代码的表格中查找相关代码 */
    const shown = () => renewal.find('.one-time-secret pre')
    expect(shown().text().split('\n')).toEqual(codes)
    expect(renewal.find('.one-time-secret button.btn-primary').exists()).toBe(true)
    expect(renewal.get<HTMLInputElement>('input').element.value).toBe('')
    expect(renewal.get('form button').attributes('disabled')).toBeDefined()
    expect(backend.sent('POST /account/recovery-codes').map((request) => request.body)).toEqual([
      { code: '222222' },
    ])

    await renewal.get('.one-time-secret button.btn-ghost').trigger('click')
    expect(shown().exists()).toBe(true)
    await renewal.get('.one-time-secret [data-confirm-close]').trigger('click')
    expect(shown().exists()).toBe(false)
    expect(renewal.get('form button').attributes('disabled')).toBeUndefined()
  })
})
