import { required } from './support/assertions'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import { ReadState } from '#components'
import { useConfirmation } from '#imports'
import AdminUserSecurity from '~/components/AdminUserSecurity.vue'
import AdminUserSessions from '~/components/AdminUserSessions.vue'
import Detail from '~/pages/admin/users/[uid].vue'
import { backend } from './support/backend'
import { accountDetail } from './support/records'

const uid = 'target1'
const read = `GET /admin/users/${uid}`

/** 在某一章节中挂载账号的详细信息页面，并等待其读取数据 */
async function open(section: string) {
  backend.signInAdministrator()
  backend.answer(read, accountDetail(uid))
  backend.answer(`${read}/lockout`, [
    { identifier: `${uid}@example.test`, locked: false, remaining_seconds: 0 },
  ])
  const view = await mountSuspended(Detail, { route: `/admin/users/${uid}?tab=${section}` })
  await flushPromises()
  return view
}

/** 打开部分导航中的某个位置 */
async function select(view: Awaited<ReturnType<typeof open>>, position: number) {
  await required(view.findAll('[role="tab"]')[position]).trigger('click')
  await flushPromises()
}

describe('the detail page of an account', () => {
  it('opens the section its address names', async () => {
    const view = await open('sessions')
    expect(view.findComponent(AdminUserSessions).exists()).toBe(true)
    expect(view.findComponent(AdminUserSecurity).exists()).toBe(false)
    const selected = view.get('[role="tab"][aria-selected="true"]')
    expect(selected.element).toBe(required(view.findAll('[role="tab"]')[2]).element)
    expect(selected.attributes('aria-controls')).toBe(
      view.get('[role="tabpanel"]').attributes('id'),
    )
  })

  it('keeps an issued password on screen across sections until it is acknowledged', async () => {
    const view = await open('security')
    backend.answer(`POST /admin/users/${uid}/password`, {
      initial_password: 'issued-once-password',
    })

    /** 查找该部分的第二个控制点，该点会在确认后发出密码 */
    const issue = () => required(view.getComponent(AdminUserSecurity).findAll('button')[1])
    await issue().trigger('click')
    useConfirmation().answer(true)
    await flushPromises()
    /** 查找显示已颁发的密码的字段 */
    const shown = () => view.find<HTMLInputElement>('.one-time-secret input')
    expect(shown().element.value).toBe('issued-once-password')
    expect(backend.sent(read)).toHaveLength(2)

    // 在首次访问后，生成凭据的部分会保持隐藏状态
    await select(view, 2)
    expect(view.findComponent(AdminUserSecurity).exists()).toBe(true)
    expect(view.get<HTMLElement>('#managed-account-security').element.hidden).toBe(true)
    expect(view.findComponent(AdminUserSessions).exists()).toBe(true)
    expect(shown().element.value).toBe('issued-once-password')
    await select(view, 1)
    expect(issue().attributes('disabled')).toBeDefined()

    await view.get('.one-time-secret button.btn-ghost').trigger('click')
    expect(shown().exists()).toBe(true)
    await view.get('.one-time-secret [data-confirm-close]').trigger('click')
    expect(shown().exists()).toBe(false)
    expect(issue().attributes('disabled')).toBeUndefined()
    expect(backend.sent(`POST /admin/users/${uid}/password`)).toHaveLength(1)
  })

  it('shows a failed read with a retry in place of an empty account', async () => {
    backend.signInAdministrator()
    backend.refuse(read, 503, 'service_unavailable')
    const view = await mountSuspended(Detail, { route: `/admin/users/${uid}` })
    await flushPromises()
    expect(view.find('[role="tablist"]').exists()).toBe(false)
    expect(view.get('[role="alert"]').text()).not.toBe('')

    backend.answer(read, accountDetail(uid))
    await view.getComponent(ReadState).get('button').trigger('click')
    await flushPromises()
    expect(view.get('h1').text()).toBe(`Account ${uid}`)
  })
})
