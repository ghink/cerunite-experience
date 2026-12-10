import { required } from './support/assertions'
import { describe, expect, it } from 'vitest'
import { backend } from './support/backend'
import { directoryPage, directoryUser } from './support/records'

const address = 'http://localhost:8080/api/v1/admin/users?page=1'

describe('the fake backend', () => {
  it('rejects an answer that the contract of its operation does not declare', async () => {
    // 未声明的成员和另一种类型的成员都以其路径来命名
    backend.answer('GET /admin/users', { ...directoryPage([directoryUser('first1')]), pages: 1 })
    await expect(backend.receive(address)).rejects.toThrow('getAdminUsers.pages: undeclared')

    const incomplete = { ...directoryUser('first1'), uid: undefined }
    backend.answer('GET /admin/users', directoryPage([incomplete as never]))
    await expect(backend.receive(address)).rejects.toThrow(
      'getAdminUsers.items[0].uid: expected string',
    )
  })

  it('rejects an answer for an address that is no catalogued operation and fails an unexpected request as a network does', async () => {
    backend.answer('GET /admin/accounts', directoryPage([]))
    await expect(backend.receive('http://localhost:8080/api/v1/admin/accounts')).rejects.toThrow(
      'no catalogued operation',
    )
    await expect(backend.receive('http://localhost:8080/api/v1/admin/stats')).rejects.toThrow(
      TypeError,
    )
  })

  it('answers with the envelope of the backend and records the request', async () => {
    backend.answer('GET /admin/users', directoryPage([directoryUser('first1')]))
    backend.refuse('POST /admin/users', 409, 'account_already_exists')
    const listed = await backend.receive(address)
    expect([
      listed.status,
      ((await listed.json()) as { data: { items: { uid: string }[] } }).data.items[0]?.uid,
    ]).toEqual([200, 'first1'])

    const body = JSON.stringify({ email: 'first1@example.test' })
    const refused = await backend.receive('http://localhost:8080/api/v1/admin/users', {
      method: 'POST',
      body,
    })
    expect([refused.status, await refused.json()]).toEqual([
      409,
      {
        code: 409,
        msg: 'account_already_exists',
        error_code: 'account_already_exists',
        data: null,
      },
    ])
    expect(required(backend.sent('POST /admin/users')[0]).body).toEqual({
      email: 'first1@example.test',
    })
    expect(required(backend.sent('GET /admin/users')[0]).query).toEqual({ page: '1' })
  })
})
