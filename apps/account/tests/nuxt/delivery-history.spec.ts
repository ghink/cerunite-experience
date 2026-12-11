import { mountSuspended } from '@nuxt/test-utils/runtime'
import { expect, it } from 'vitest'
import DeliveryHistoryRow from '~/components/DeliveryHistoryRow.vue'

it('shows the purpose of login codes and only lets queued tests be retried', async () => {
  const failed = {
    id: 2,
    kind: 'sms',
    state: 'failed',
    attempts: 1,
    last_status: 200,
    last_result: 'provider_rejected',
    endpoint_id: null,
    event_id: 'user-attempt',
    purpose: 'login',
    next_attempt_at: '2026-01-01T00:00:00Z',
    created_at: '2026-01-01T00:00:00Z',
  }
  const view = await mountSuspended(DeliveryHistoryRow, {
    props: { delivery: failed, stateLabel: 'Failed', busy: false, destinationName: 'Gateway' },
  })
  expect(view.text()).toContain('Sign-in code')
  expect(view.text()).toContain('Request a new code')
  expect(view.find('button').exists()).toBe(false)

  const test = { ...failed, id: 1, event_id: 'operator-test', purpose: 'test' }
  await view.setProps({ delivery: test })
  expect(view.text()).toContain('Test delivery')
  await view.get('button').trigger('click')
  expect(view.emitted('retry')).toEqual([[test]])
  view.unmount()
})
