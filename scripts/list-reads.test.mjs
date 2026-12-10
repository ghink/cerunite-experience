import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as vue from 'vue'
import {
  accountWorkspace,
  allowPasskey,
  fixtureAccount,
  rejection,
  sessionEnded,
  settle,
  verificationPrompt,
} from './account-fixtures.mjs'
import { deferred, renderMarkup, useLocale } from './shell-fixtures.mjs'
import { loadSource } from './interaction-harness.mjs'

const components = 'layers/ui/app/components/'

/** 在带有指定地址查询的列表页面上构建管理员工作区 */
function listWorkspace(query = {}) {
  const user = fixtureAccount({ admin: true })
  return accountWorkspace({ user, path: '/admin/users', middleware: 'admin', query })
}

/** 在一个一次性作用域中创建一个分页列表，读取测试后会自行完成初始化 */
function pagedList(workspace, options = {}) {
  const reads = []
  const scope = vue.effectScope()
  const list = scope.run(() =>
    workspace.globals.usePagedQuery({
      filters: { q: '', disabled: '' },
      addressed: true,
      /** 记录一个读取的值，并留给测试来确认 */
      read: (filters, page) => {
        const task = deferred()
        reads.push({ filters: { ...filters }, page, ...task })
        return task.promise
      },
      ...options,
    }),
  )
  /** 处理该列表及其监控者 */
  function close() {
    scope.stop()
  }
  return { list, reads, close }
}

/** 开始列表操作，响应读取操作以获取请求页面内容，并等待该操作完成 */
async function answered(reads, action, result) {
  const pending = action()
  await settle()
  const read = reads.at(-1)
  if (result instanceof Error) read.reject(result)
  else read.resolve({ page: read.page, ...result })
  await pending
  await settle()
}

/** 描述了包含每页两个记录的五个记录列表 */
function pageOf(...names) {
  return { items: names.map((name) => ({ name })), total: 5, page_size: 2 }
}

test('a read reports whether it was shown, keeps earlier data on failure and can be repeated', async () => {
  const workspace = listWorkspace()
  const scope = vue.effectScope()
  const query = scope.run(() => workspace.globals.useLatestQuery('initial'))
  let failing = true
  /** 在测试数据允许读取成功之前一直失败 */
  async function read() {
    if (failing) throw rejection(503, { publicMessage: 'Unavailable' })
    return 'stored'
  }

  assert.equal(await query.reload(), false)
  assert.equal(await query.load(read), false)
  assert.equal(query.loaded.value, false)
  assert.equal(query.error.value, 'Unavailable')
  assert.equal(query.data.value, 'initial')

  // 重复相同的读取操作，只要能够成功即可
  failing = false
  assert.equal(await query.reload(), true)
  assert.equal(query.loaded.value, true)
  assert.equal(query.error.value, '')
  assert.equal(query.data.value, 'stored')

  // 后续失败导致之前的读取结果仍然有效
  failing = true
  assert.equal(await query.reload(), false)
  assert.equal(query.data.value, 'stored')
  assert.equal(query.loaded.value, true)
  query.reset()
  assert.equal(query.loaded.value, false)
  assert.equal(query.data.value, 'initial')
  scope.stop()
})

test('an older read never replaces a newer one and a disposed owner shows nothing', async () => {
  const workspace = listWorkspace()
  const scope = vue.effectScope()
  const query = scope.run(() => workspace.globals.useLatestQuery('initial'))
  const first = deferred()
  const second = deferred()
  const older = query.load(() => first.promise)
  const newer = query.load(() => second.promise)
  second.resolve('latest')
  assert.equal(await newer, true)
  first.reject(rejection(500, { publicMessage: 'Late failure' }))
  assert.equal(await older, false)
  assert.equal(query.data.value, 'latest')
  assert.equal(query.error.value, '')

  const disposed = deferred()
  const last = query.load(() => disposed.promise)
  scope.stop()
  disposed.resolve('disposed')
  assert.equal(await last, false)
  assert.equal(query.data.value, 'latest')
})

test('a page is shown only once its read has succeeded and a failed one can be repeated', async () => {
  const workspace = listWorkspace()
  const { list, reads, close } = pagedList(workspace)
  try {
    await answered(reads, list.start, pageOf('a', 'b'))
    assert.equal(list.page.value, 1)
    assert.equal(list.hasPrevious.value, false)
    assert.equal(list.hasNext.value, true)

    // 如果页面失败，将保留显示的页面及其记录
    await answered(reads, () => list.turn(1), rejection(503, { publicMessage: 'Unavailable' }))
    assert.equal(reads.at(-1).page, 2)
    assert.equal(list.page.value, 1)
    assert.deepEqual(list.items.value, [{ name: 'a' }, { name: 'b' }])
    assert.equal(list.error.value, 'Unavailable')
    assert.deepEqual(workspace.navigation, [])

    // 读取失败后重试原请求的页码
    await answered(reads, list.retry, pageOf('c', 'd'))
    assert.equal(reads.at(-1).page, 2)
    assert.equal(list.page.value, 2)
    assert.equal(list.error.value, '')
    assert.equal(list.hasPrevious.value, true)
    await answered(reads, () => list.turn(1), pageOf('e'))
    assert.equal(list.page.value, 3)
    assert.equal(list.hasNext.value, false)
  } finally {
    close()
  }
})

test('a failed search keeps the shown filters and the edited ones', async () => {
  const workspace = listWorkspace()
  const { list, reads, close } = pagedList(workspace)
  try {
    await answered(reads, list.start, pageOf('a', 'b'))
    await answered(reads, () => list.turn(1), pageOf('c', 'd'))
    list.draft.q = 'zhang'
    await answered(reads, list.search, rejection(503, { publicMessage: 'Unavailable' }))
    assert.deepEqual(reads.at(-1).filters, { q: 'zhang', disabled: '' })
    assert.equal(reads.at(-1).page, 1)
    assert.deepEqual(list.filters.value, { q: '', disabled: '' })
    assert.equal(list.page.value, 2)
    assert.equal(list.draft.q, 'zhang')

    // 重复搜索应用了他们第一页上的过滤器
    await answered(reads, list.retry, { items: [{ name: 'z' }], total: 1, page_size: 2 })
    assert.deepEqual(list.filters.value, { q: 'zhang', disabled: '' })
    assert.equal(list.page.value, 1)

    // 再次阅读并重新开始，保留已显示的过滤器，无论正在编辑什么
    list.draft.q = 'pending search'
    await answered(reads, list.refresh, { items: [{ name: 'z' }], total: 1, page_size: 2 })
    assert.deepEqual(reads.at(-1).filters, { q: 'zhang', disabled: '' })
    assert.equal(list.draft.q, 'zhang')
    await answered(reads, list.clear, pageOf('a', 'b'))
    assert.deepEqual(list.filters.value, { q: '', disabled: '' })
  } finally {
    close()
  }
})

test('an out-of-range address loads page one and preserves other query entries on retry', async () => {
  const workspace = listWorkspace({ page: '100001', q: 'saved', ui_locales: 'en' })
  const { list, reads, close } = pagedList(workspace)
  try {
    await answered(reads, list.start, rejection(503))
    await answered(reads, list.retry, pageOf('first'))
    assert.deepEqual(
      reads.map(({ page }) => page),
      [1, 1],
    )
    assert.deepEqual(workspace.route.query, { q: 'saved', ui_locales: 'en' })
  } finally {
    close()
  }
})

test('the address restores a list and follows what is shown without a history entry', async () => {
  const workspace = listWorkspace({ q: 'zhang', disabled: 'true', page: '4', ui_locales: 'en' })
  const { list, reads, close } = pagedList(workspace)
  try {
    assert.deepEqual({ ...list.draft }, { q: 'zhang', disabled: 'true' })
    await answered(reads, list.start, { ...pageOf('g', 'h'), total: 8 })
    assert.deepEqual(reads[0].filters, { q: 'zhang', disabled: 'true' })
    assert.equal(reads[0].page, 4)
    assert.deepEqual(workspace.navigation, [])

    // 所示的搜索使用了与默认值不同的条目
    list.draft.disabled = ''
    await answered(reads, list.search, pageOf('a', 'b'))
    const query = { q: 'zhang', ui_locales: 'en' }
    assert.deepEqual(workspace.navigation, [{ path: '/admin/users', query, hash: '' }])
    assert.equal(workspace.route.fullPath, '/admin/users?q=zhang&ui_locales=en')
    await answered(reads, () => list.turn(1), pageOf('c', 'd'))
    assert.equal(workspace.route.query.page, '2')
  } finally {
    close()
  }
})

test('a refresh moves an invalidated final page to the last available page', async () => {
  const workspace = listWorkspace({ disabled: 'false', page: '2' })
  const { list, reads, close } = pagedList(workspace)
  try {
    await answered(reads, list.start, { ...pageOf('c'), total: 3 })
    const refresh = list.refresh()
    reads[1].resolve({ ...pageOf(), page: 2, total: 2 })
    await settle()
    assert.equal(list.page.value, 2)
    assert.deepEqual(reads[2].filters, { q: '', disabled: 'false' })
    assert.equal(reads[2].page, 1)
    reads[2].resolve({ ...pageOf('a', 'b'), page: 1, total: 2 })
    assert.equal(await refresh, true)
    await settle()
    assert.equal(list.page.value, 1)
    assert.equal(list.items.value.length, 2)
    assert.equal(workspace.route.query.page, undefined)
  } finally {
    close()
  }
})

test('an address write still under way cannot undo a newer result at the original address', async () => {
  const workspace = listWorkspace({ ui_locales: 'en' })
  const writes = []
  const globals = {
    ...workspace.globals,
    /** 将每个导航操作推迟到测试执行时 */
    navigateTo(location) {
      const arrival = deferred()
      writes.push({ location, ...arrival })
      return arrival.promise
    },
  }
  const composables = 'layers/ui/app/composables/'
  Object.assign(globals, loadSource(`${composables}useRouteQuery.ts`, globals))
  Object.assign(globals, loadSource(`${composables}usePagedQuery.ts`, globals))

  /** 完成下一个导航步骤，并等待地址监视器 */
  async function arrive() {
    const write = writes.shift()
    workspace.route.query = write.location.query
    write.resolve()
    await settle()
  }

  const { list, reads, close } = pagedList({ ...workspace, globals })
  try {
    await answered(reads, list.start, pageOf('all'))
    list.draft.q = 'filtered'
    await answered(reads, list.search, pageOf('filtered'))
    await answered(reads, list.clear, pageOf('latest'))
    assert.equal(writes.length, 1)
    await arrive()
    assert.equal(reads.length, 3)
    assert.equal(list.draft.q, '')
    assert.equal(writes.length, 1)
    await arrive()
    assert.deepEqual(workspace.route.query, { ui_locales: 'en' })
    assert.deepEqual(list.items.value, [{ name: 'latest' }])
  } finally {
    close()
  }
})

test('an address that changes without a read is followed and an unusable page is the first page', async () => {
  const workspace = listWorkspace({ page: 'x' })
  const { list, reads, close } = pagedList(workspace)
  try {
    await answered(reads, list.start, pageOf('a', 'b'))
    assert.equal(reads[0].page, 1)
    assert.deepEqual(workspace.navigation, [{ path: '/admin/users', query: {}, hash: '' }])

    // 点击链接查看其他过滤器的相同页面
    workspace.route.query = { q: 'li', page: '2' }
    await settle()
    assert.deepEqual(reads[1].filters, { q: 'li', disabled: '' })
    assert.equal(reads[1].page, 2)
    reads[1].resolve({ page: 2, ...pageOf('c', 'd') })
    await settle()
    assert.equal(list.page.value, 2)
    assert.equal(list.draft.q, 'li')
    assert.equal(reads.length, 2)
    assert.equal(workspace.navigation.length, 1)
  } finally {
    close()
  }
})

test('a list outside the address never navigates and believes the page and page size the server states', async () => {
  const workspace = listWorkspace({ q: 'ignored', page: '9' })
  const { list, reads, close } = pagedList(workspace, { addressed: false })
  try {
    await answered(reads, list.start, { ...pageOf('a', 'b'), page: 1 })
    assert.deepEqual(reads[0].filters, { q: '', disabled: '' })
    assert.equal(reads[0].page, 1)
    await answered(reads, () => list.turn(3), { ...pageOf('e'), page: 3 })
    assert.equal(reads[1].page, 4)
    assert.equal(list.page.value, 3)
    assert.equal(list.hasNext.value, false)

    // 更大的页面尺寸会移动最后一页
    await answered(reads, list.refresh, { ...pageOf('e'), page: 3, page_size: 1 })
    assert.equal(list.hasNext.value, true)
    await answered(reads, list.restart, pageOf('a', 'b'))
    assert.equal(list.page.value, 1)
    assert.deepEqual(workspace.navigation, [])
  } finally {
    close()
  }
})

test('a page read again after an ended session was restored is shown with its own position', async () => {
  const user = fixtureAccount({ admin: true })
  const workspace = accountWorkspace({ user, path: '/admin/users', middleware: 'admin' })
  const prompt = verificationPrompt(workspace)
  const { list, reads, close } = pagedList(workspace)
  try {
    await answered(reads, list.start, pageOf('a', 'b'))
    workspace.sessions.account = null
    await answered(reads, () => list.turn(1), sessionEnded())
    assert.equal(list.page.value, 1)
    assert.equal(workspace.globals.useReauthentication().pending.value.reason, 'session')

    // 再次登录以继续中断的读取过程
    allowPasskey(workspace, { account: user, admin: user })
    await prompt.state.verify(true)
    await answered(reads, workspace.globals.useReauthentication().resume, pageOf('c', 'd'))
    assert.equal(reads.at(-1).page, 2)
    assert.equal(list.page.value, 2)
    assert.deepEqual(list.items.value, [{ name: 'c' }, { name: 'd' }])
  } finally {
    close()
    prompt.close()
  }
})

test('a selected section is kept in the address and follows it', async () => {
  const workspace = listWorkspace({ tab: 'sessions', ui_locales: 'en' })
  const scope = vue.effectScope()
  const sections = ['profile', 'security', 'sessions']
  const selected = scope.run(() => workspace.globals.useRouteTab(sections, 'profile'))
  assert.equal(selected.value, 'sessions')

  selected.value = 'security'
  await settle()
  const written = { path: '/admin/users', query: { tab: 'security', ui_locales: 'en' }, hash: '' }
  assert.deepEqual(workspace.navigation, [written])

  // 第一部分无需输入，未知值将选择第一部分
  selected.value = 'profile'
  await settle()
  assert.deepEqual(workspace.route.query, { ui_locales: 'en' })
  workspace.route.query = { tab: 'unknown' }
  await settle()
  assert.equal(selected.value, 'profile')
  workspace.route.query = { tab: 'sessions' }
  await settle()
  assert.equal(selected.value, 'sessions')
  assert.equal(workspace.navigation.length, 2)
  scope.stop()
})

test('a section selected while the address is still being written is kept', async () => {
  const route = vue.reactive({ path: '/admin/messaging', query: {}, hash: '' })
  const arrivals = []
  let refused = null
  const composables = 'layers/ui/app/composables/'
  const page = {
    ...vue,
    /** 提供测试数据路由 */
    useRoute: () => route,
    /** 在测试允许之前，持续保留每个导航状态；或者一旦测试统计到拒绝次数，则拒绝该导航状态 */
    navigateTo: (location) =>
      new Promise((resolve) => {
        if (refused !== null) return resolve(refused++)

        arrivals.push(() => {
          route.query = location.query
          resolve()
        })
      }),
  }
  Object.assign(page, loadSource(`${composables}useRouteQuery.ts`, page))
  const { useRouteTab } = loadSource(`${composables}useRouteTab.ts`, page)
  const scope = vue.effectScope()
  const selected = scope.run(() => useRouteTab(['delivery', 'email', 'sms'], 'delivery'))

  // 在已有一个被拒绝的字段并开启了另一个部分之后，才会出现第一个写入
  selected.value = 'email'
  await settle()
  selected.value = 'sms'
  await settle()
  arrivals.shift()()
  await settle()
  assert.equal(selected.value, 'sms')

  while (arrivals.length) {
    arrivals.shift()()
    await settle()
  }
  assert.equal(selected.value, 'sms')
  assert.equal(route.query.tab, 'sms')

  // 地址确定后，再次进行地址变更
  route.query = { tab: 'email' }
  await settle()
  assert.equal(selected.value, 'email')

  // 不尝试再次进行不移动地址的导航操作
  refused = 0
  selected.value = 'delivery'
  await settle()
  await settle()
  assert.equal(refused, 1)
  assert.equal(selected.value, 'delivery')
  scope.stop()
})

test('the way back to a list is its last shown address and never another page', () => {
  const workspace = listWorkspace()
  const origin = workspace.globals.useListReturn('/admin/users')
  assert.equal(origin.address.value, '/admin/users')
  const shown = '/admin/users?q=zhang&page=4#results'
  origin.remember(shown)
  for (const other of ['/admin/users/selected', '/admin/users-extra', '/admin/clients?tab=spa']) {
    origin.remember(other)
    assert.equal(workspace.globals.useListReturn('/admin/users').address.value, shown)
  }
  assert.equal(workspace.globals.useListReturn('/admin/clients').address.value, '/admin/clients')
})

test('page controls state the position and offer only the neighbours that exist', async () => {
  const globals = { ...vue, useLocale }
  const source = `${components}PageControls.vue`
  const first = await renderMarkup(source, globals, {
    page: 1,
    total: 1234,
    previous: false,
    next: true,
  })
  assert.match(first, /共 1,234 条 · 第 1 页/)
  assert.match(first, /<button[^>]*disabled[^>]*>\s*上一页/)
  assert.doesNotMatch(first, /<button[^>]*disabled[^>]*>\s*下一页/)

  const busy = await renderMarkup(source, globals, {
    page: 2,
    total: 60,
    previous: true,
    next: true,
    busy: true,
    summary: 'Page 2',
  })
  assert.match(busy, /Page 2/)
  assert.equal(busy.match(/disabled/g).length, 2)
})
