import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ref } from 'vue'
import { loadSource } from './interaction-harness.mjs'
import { deferred } from './shell-fixtures.mjs'

const scopeChanged = Error('Administrator changed')

/** 在同一应用及其管理员身份下提供两个页面读取器 */
function fixture() {
  const app = {}
  const identity = ref({ uid: 'first' })
  const { useResourceReads } = loadSource('apps/account/app/composables/useResourceReads.ts', {
    /** 为每个读取器提供相同的应用 */
    useNuxtApp: () => app,
    /** 为管理员提供身份信息 */
    useState: () => identity,
    ErrQueryFailed: scopeChanged,
  })
  return { first: useResourceReads(), second: useResourceReads(), identity }
}

test('administrator pages share their running and recent catalogue reads', async () => {
  const { first, second } = fixture()
  const response = deferred()
  let requests = 0

  /** 发起目录请求 */
  function request() {
    requests += 1
    return response.promise
  }

  const a = first.read('applications', request)
  const b = second.read('applications', request)
  assert.equal(requests, 1)
  response.resolve('applications')
  assert.deepEqual(await Promise.all([a, b]), ['applications', 'applications'])
  assert.equal(await second.read('applications', request), 'applications')
  assert.equal(requests, 1)
})

test('a catalogue request is cancelled when its last reader leaves', async () => {
  const { first, second } = fixture()
  const firstReader = new AbortController()
  const secondReader = new AbortController()
  let transportSignal

  /** 在共享请求被取消之前，保持目录处于待处理状态 */
  function request(signal) {
    transportSignal = signal
    return new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true })
    })
  }

  const a = first.read('applications', request, false, firstReader.signal)
  const b = second.read('applications', request, false, secondReader.signal)
  firstReader.abort()
  await assert.rejects(a, { name: 'AbortError' })
  assert.equal(transportSignal.aborted, false)
  secondReader.abort()
  await assert.rejects(b, { name: 'AbortError' })
  assert.equal(transportSignal.aborted, true)
  assert.equal(await first.read('applications', async () => 'fresh'), 'fresh')
})

test('an accepted change supersedes an earlier read of the catalogue', async () => {
  for (const outcome of ['success', 'failure']) {
    const { first, second } = fixture()
    const prior = deferred()
    const next = deferred()
    let requests = 0

    /** 返回每个目录请求的响应 */
    function request() {
      requests += 1
      return requests === 1 ? prior.promise : next.promise
    }

    const oldRead = first.read('connectors', request)
    second.invalidate('connectors')
    const currentRead = second.read('connectors', request)
    if (outcome === 'success') prior.resolve('old')
    else prior.reject(new TypeError('connection interrupted'))
    next.resolve('new')
    assert.deepEqual(await Promise.all([oldRead, currentRead]), ['new', 'new'])
    assert.equal(requests, 2)
  }
})

test('catalogue failures can be retried and results stay within their administrator', async () => {
  const { first, second, identity } = fixture()
  const earlier = deferred()
  const original = first.read('applications', () => earlier.promise)
  identity.value = { uid: 'second' }
  const failure = Error('Unavailable catalogue')
  await assert.rejects(
    second.read('applications', () => Promise.reject(failure)),
    failure,
  )
  assert.equal(await second.read('applications', async () => 'second account'), 'second account')
  earlier.resolve('first account')
  await assert.rejects(original, scopeChanged)
  assert.equal(await first.read('applications', async () => 'spare answer'), 'second account')
})

test('an explicit refresh bypasses saved settings and shares the running request', async () => {
  const { first, second } = fixture()
  const pending = deferred()
  assert.equal(await first.read('instance-settings', async () => 'initial'), 'initial')

  const refreshed = first.read('instance-settings', () => pending.promise, true)
  const joined = second.read('instance-settings', async () => 'another request', true)
  pending.resolve('current')
  assert.deepEqual(await Promise.all([refreshed, joined]), ['current', 'current'])
})

test('mini-program inventories expire by application and platform changes refresh all of them', async () => {
  const { first, second } = fixture()
  await first.read('mini-programs:first-app', async () => 'first application')
  await first.read('mini-programs:second-app', async () => 'second application')
  await first.read('connectors', async () => 'connectors')
  second.invalidate('mini-programs:first-app')

  assert.equal(
    await first.read('mini-programs:first-app', async () => 'updated first'),
    'updated first',
  )
  assert.equal(
    await first.read('mini-programs:second-app', async () => 'new second'),
    'second application',
  )

  second.invalidate('platforms')
  assert.equal(await first.read('mini-programs:first-app', async () => 'new first'), 'new first')
  assert.equal(await first.read('mini-programs:second-app', async () => 'new second'), 'new second')
  assert.equal(await first.read('connectors', async () => 'new connectors'), 'connectors')
})

test('application queries capture their filters independently and an application write expires every page', async () => {
  const { first, second } = fixture()
  let requests = 0
  const pages = []
  const { useApplicationDirectory } = loadSource(
    'apps/account/app/composables/useApplicationDirectory.ts',
    {
      /** 提供特定范围的管理员缓存 */
      useResourceReads: () => first,
      /** 统计对应用目录的请求数量 */
      useCeruniteAPI: () => ({
        /** 标识查询的当前服务器请求 */
        async call(_operation, { query }) {
          await Promise.resolve()
          pages.push(query.page)
          return ++requests
        },
      }),
    },
  )
  const { read } = useApplicationDirectory()

  const filters = { page: 1, disabled: false }
  const original = read(filters)
  filters.page = 2
  assert.equal(await original, 1)
  assert.deepEqual(pages, [1])
  assert.equal(await read({ disabled: false, page: 1, sort: undefined }), 1)
  assert.equal(await read({ page: 2, disabled: false }), 2)
  assert.equal(await read({ page: 1, disabled: true }), 3)
  second.invalidate('applications')
  assert.equal(await read({ page: 1, disabled: false }), 4)
  assert.equal(await read({ page: 2, disabled: false }), 5)
  assert.equal(await read({ page: 1, disabled: true }), 6)
})
