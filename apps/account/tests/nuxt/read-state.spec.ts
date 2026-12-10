import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import { AdminUsageStatistics, InteractionFailure, ReadState } from '#components'
import { backend, type SentRequest } from './support/backend'

describe('the state of a read', () => {
  it('offers to reload when a read fails and reserves the empty view for a successful read', async () => {
    const props = {
      loading: true,
      loaded: false,
      error: '',
      empty: true,
      loadingText: 'Loading',
    }
    const view = await mountSuspended(ReadState, { props, attachTo: document.body })
    const search = document.body.appendChild(document.createElement('input'))

    try {
      expect(view.attributes('aria-busy')).toBe('true')
      expect(view.get('[role="status"]').text()).toBe('Loading')
      search.focus()
      await view.setProps({ error: 'Unavailable', loading: false })
      expect(view.text()).toContain('Unavailable')
      const retry = view.get('button')
      expect(document.activeElement).toBe(search)

      retry.element.focus()
      await retry.trigger('click')
      expect(view.emitted('retry')).toHaveLength(1)
      await view.setProps({ error: '', loading: true })
      await view.setProps({ error: 'Still unavailable', loading: false })
      await flushPromises()

      expect(document.activeElement).toBe(view.get('button').element)
    } finally {
      view.unmount()
      search.remove()
    }
  })
  it('keeps the last records during refresh and suppresses an empty result after a failed refresh', async () => {
    const props = {
      loading: true,
      loaded: true,
      error: '',
      empty: false,
      loadingText: 'Reading',
      emptyText: 'No results',
    }

    const view = await mountSuspended(ReadState, {
      props,
      slots: {
        /** 渲染之前加载的记录 */
        default: () => 'Saved records',
      },
    })
    expect(view.text()).toContain('Saved records')
    // 在第一次读取完成后显示错误
    await view.setProps({ loading: false, error: 'Unavailable' })
    expect(view.text()).toContain('Saved records')
    await view.setProps({ empty: true })
    expect(view.text()).not.toContain('No results')
    expect(view.get('[role="alert"]').text()).toBe('Unavailable')
  })
})

describe('the reporting date', () => {
  const read = 'GET /admin/stats'
  const latest = '2026-11-18'
  const metric = { count: 0, delta: 0 }

  /** 报告选定的或最新可用的日期 */
  const statistics = ({ query }: SentRequest) => ({
    users: 0,
    clients: 0,
    sessions: 0,
    overview: {
      date: query.date || latest,
      min_date: '2026-10-01',
      max_date: latest,
      new_day: metric,
      new_week: metric,
      dau: metric,
      wau: metric,
      mau: metric,
      curve: [],
    },
  })

  it('returns to the latest statistics and clears the selected date from the address', async () => {
    backend.signInAdministrator()
    backend.answer(read, statistics)
    const view = await mountSuspended(AdminUsageStatistics, { route: '/admin?date=2026-11-10' })

    try {
      await flushPromises()
      const date = view.get<HTMLInputElement>('input[type="date"]')
      expect(date.element.value).toBe('2026-11-10')
      await date.setValue('')
      await flushPromises()

      expect(backend.sent(read).map((request) => request.query)).toEqual([
        { date: '2026-11-10' },
        {},
      ])
      expect(date.element.value).toBe(latest)
      await expect.poll(() => view.vm.$router.currentRoute.value.query.date).toBeUndefined()
    } finally {
      view.unmount()
    }
  })

  it('replaces an expired bookmark with today through the recovery button', async () => {
    backend.signInAdministrator()
    backend.refuse(read, 400, 'request_invalid')
    const view = await mountSuspended(AdminUsageStatistics, { route: '/admin?date=2020-01-01' })

    try {
      await flushPromises()
      const recover = view.get('button')
      expect(recover.text()).toBe('View today')
      expect(view.vm.$router.currentRoute.value.query.date).toBe('2020-01-01')

      backend.answer(read, statistics)
      await recover.trigger('click')
      await flushPromises()
      expect(backend.sent(read).map((request) => request.query)).toEqual([
        { date: '2020-01-01' },
        {},
      ])
      expect(view.get<HTMLInputElement>('input[type="date"]').element.value).toBe(latest)
      await expect.poll(() => view.vm.$router.currentRoute.value.query.date).toBeUndefined()
    } finally {
      view.unmount()
    }
  })
})

describe('device recovery focus', () => {
  it('focuses the new-code action when a device request is terminal', async () => {
    const props = { error: 'Expired', restartText: 'Enter another code', retryable: false }
    const view = await mountSuspended(InteractionFailure, { props, attachTo: document.body })
    try {
      await flushPromises()
      const restart = view.get('button')
      expect(restart.text()).toBe(props.restartText)
      expect(document.activeElement).toBe(restart.element)
      await restart.trigger('click')
      expect(view.emitted('restart')).toHaveLength(1)
    } finally {
      view.unmount()
    }
  })
})
