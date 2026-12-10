import { required } from './support/assertions'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import Directory from '~/pages/admin/users/index.vue'
import { PageControls } from '#components'
import { backend } from './support/backend'
import { directoryPage, directoryUser } from './support/records'

const read = 'GET /admin/users'

/** 将目录挂载到指定地址，并等待其首次读取操作完成 */
async function open(address = '/admin/users') {
  const view = await mountSuspended(Directory, { route: address })
  await flushPromises()
  return view
}

describe('the user directory', () => {
  it('loads pending invitations only on opening their section and names each revoke action', async () => {
    const invitations = 'GET /admin/invitations'
    backend.answer(read, directoryPage([]))
    backend.answer(invitations, {
      items: [
        {
          id: 'fixture-invitation',
          email: 'invitee@example.test',
          display_name: 'Proposed name',
          issued_by: 'machine:fixture',
          created_at: '2026-11-19T00:00:00Z',
          expires_at: '2026-11-20T00:00:00Z',
        },
      ],
      total: 1,
      page: 1,
      page_size: 25,
    })
    const view = await open()

    expect(backend.sent(invitations)).toEqual([])
    const panel = view.get<HTMLDetailsElement>('details')
    panel.element.open = true
    await panel.trigger('toggle')
    await flushPromises()
    expect(backend.sent(invitations).map((request) => request.query)).toEqual([{ page: '1' }])
    expect(panel.text()).toContain('machine:fixture')
    expect(panel.find('button[aria-label*="invitee@example.test"]').exists()).toBe(true)
  })

  it('restores the search form from the address and resets the page when filters change', async () => {
    backend.answer(read, directoryPage([directoryUser('second1')], 51, 2))
    const address = '/admin/users?q=ann&disabled=true&admin=false&page=2'
    const view = await open(address)
    expect(backend.sent(read).map((request) => request.query)).toEqual([
      { page: '2', q: 'ann', disabled: 'true', admin: 'false' },
    ])
    expect(view.vm.$router.currentRoute.value.fullPath).toBe(address)
    expect(view.getComponent(PageControls).props()).toMatchObject({ page: 2, total: 51 })
    expect(view.findAll('tbody tr')).toHaveLength(1)
    expect(view.get<HTMLInputElement>('input[type="search"]').element.value).toBe('ann')
    const filters = view.findAll<HTMLSelectElement>('form select')
    expect(filters.map((filter) => filter.element.value)).toEqual(['true', 'false', '', ''])

    backend.answer(read, directoryPage([directoryUser('first1')], 51))
    await required(filters[0]).setValue('')
    await expect
      .poll(() => view.vm.$router.currentRoute.value.query)
      .toEqual({ q: 'ann', admin: 'false' })
    await required(filters[1]).setValue('')
    await expect.poll(() => view.vm.$router.currentRoute.value.fullPath).toBe('/admin/users?q=ann')
    expect(backend.sent(read).at(-1)?.query).toEqual({ page: '1', q: 'ann' })
    expect(useListReturn('/admin/users').address.value).toBe('/admin/users?q=ann')
  })

  it('shows a failed first read as a failure with a reload, not as an empty directory', async () => {
    backend.refuse(read, 503, 'service_unavailable')
    const view = await open()
    expect(view.find('.empty-state').exists()).toBe(false)
    expect(view.find('tbody').exists()).toBe(false)
    expect(view.get('[role="alert"]').text()).not.toBe('')

    // 重新加载会重复读取操作，并用记录替代之前的失败结果

    backend.answer(read, directoryPage([directoryUser('first1'), directoryUser('first2')]))
    await view.get('[aria-busy] button').trigger('click')
    await flushPromises()
    expect(view.findAll('tbody tr')).toHaveLength(2)
    expect(view.find('[role="alert"]').exists()).toBe(false)
  })

  it('names an empty result as empty once the read has succeeded', async () => {
    backend.answer(read, directoryPage([]))
    const view = await open()
    expect(view.get('.empty-state').text()).not.toBe('')
    expect(view.find('[aria-busy] [role="alert"]').exists()).toBe(false)
  })
})

describe('user directory pagination', () => {
  it('keeps the displayed page and its address until the failed next page can be read', async () => {
    backend.sequence(
      read,
      { status: 200, answer: directoryPage([directoryUser('first1')], 101, 1) },
      { status: 200, answer: directoryPage([directoryUser('second1')], 101, 2) },
      { status: 503, code: 'service_unavailable' },
      { status: 200, answer: directoryPage([directoryUser('third1')], 101, 3) },
    )

    const view = await open()
    const [previous, next] = view.getComponent(PageControls).findAll('button')
    expect([
      required(previous).attributes('disabled'),
      required(next).attributes('disabled'),
    ]).toEqual(['', undefined])
    await required(next).trigger('click')
    await expect.poll(() => view.vm.$router.currentRoute.value.query.page).toBe('2')

    // 失败的转换操作会保持第二页的可用性，同时可以重试下一页的操作
    await required(next).trigger('click')
    await flushPromises()
    expect(view.vm.$router.currentRoute.value.query.page).toBe('2')
    expect(view.findAll('tbody tr')).toHaveLength(1)
    expect(view.text()).toContain('second1')

    await required(next).trigger('click')
    await expect.poll(() => view.vm.$router.currentRoute.value.query.page).toBe('3')
    expect(view.text()).toContain('third1')
    expect(backend.sent(read).map((request) => request.query.page)).toEqual(['1', '2', '3', '3'])
  })

  it('keeps text entered while a page read is pending', async () => {
    backend.answer(read, directoryPage([directoryUser('first1')], 51, 1))
    const view = await open('/admin/users?q=applied')
    const nextPage = Promise.withResolvers<ReturnType<typeof directoryPage>>()
    backend.answer(read, nextPage.promise)

    const next = required(view.getComponent(PageControls).findAll('button')[1])
    await next.trigger('click')
    const filter = view.get<HTMLInputElement>('input[type="search"]')
    await filter.setValue('unsent search')
    nextPage.resolve(directoryPage([directoryUser('second1')], 51, 2))
    await flushPromises()

    expect(backend.sent(read).at(-1)?.query).toEqual({ page: '2', q: 'applied' })
    expect(view.text()).toContain('second1')
    expect(filter.element.value).toBe('unsent search')
  })
})
