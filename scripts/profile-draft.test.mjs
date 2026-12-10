import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import * as vue from 'vue'
import { accountWorkspace, fixtureAccount, rejection } from './account-fixtures.mjs'
import { loadSource, mountSetup } from './interaction-harness.mjs'

const require = createRequire(import.meta.url)
const { createRouter, createMemoryHistory, isNavigationFailure } = require('vue-router')
const drafts = loadSource('layers/ui/app/composables/useFormDraft.ts', vue)
const merging = loadSource('layers/ui/app/utils/draftRebase.ts')
const profileEditor = 'apps/account/app/components/AccountProfileEditor.vue'

/** 为异步流程测试提供一个明确的响应 */
function pendingResponse() {
  let resolve, reject
  const promise = new Promise((accept, decline) => {
    resolve = accept
    reject = decline
  })
  return { promise, resolve, reject }
}

/** 无需浏览器或后端即可提供可观察的操作反馈 */
function feedback() {
  const busy = vue.ref(false),
    error = vue.ref(''),
    success = vue.ref('')
  /** 执行一个测试数据操作并记录其出现的失败情况 */
  async function run(action) {
    if (busy.value) return
    busy.value = true
    try {
      await action()
    } catch (failure) {
      error.value = failure.message
    } finally {
      busy.value = false
    }
  }
  return { busy, error, success, run }
}

/** 为身份验证和退出回归测试提供了一个真正的本地路由器 */
function localRouter() {
  return createRouter({
    history: createMemoryHistory(),
    routes: ['/login', '/profile', '/security', '/authorize', '/device'].map((path) => ({
      path,
      component: {},
    })),
  })
}

test('profile departure uses the draft baseline and a slow save cannot hide later input', async () => {
  const router = localRouter()
  await router.push('/profile')
  const user = vue.ref({ uid: 'fixture', display_name: 'Saved fixture', username: '', profile: {} })
  const response = pendingResponse()
  let confirm = false

  const component = mountSetup(profileEditor, {
    ...drafts,
    ...merging,
    /** 提供已登录的测试数据账号 */
    useAccount: () => ({
      user,
      /** 返回当前测试数据中的账号，作为已更新的会话 */
      refresh: async () => ({ user: user.value }),
    }),
    /** 为受测试数据控制的客户端提供配置 */
    useCeruniteAPI: () => ({
      /** 在测试数据稳定之前，暂缓保存响应 */
      call: () => response.promise,
    }),

    useFeedback: feedback,
    /** 提供普通个人资料测试数据的会话生命周期 */
    useSessionEndingChange: () => ({
      /** 在普通保存过程中拒绝意外的会话终止 */
      finish: () => assert.fail('unexpected session termination'),
    }),
    /** 提供空公共配置 */
    usePublicConfig: () => ({ data: vue.ref({}) }),

    window: {
      /** 根据测试数据的判断，对离开提示作出响应 */
      confirm: () => confirm,
    },
    /** 将页面的离开保护机制注册到本地路由器 */
    onBeforeRouteLeave: (guard) => router.beforeEach(() => guard()),
    /** 通过本地路由器发送个人资料导航信息 */
    navigateTo: (target) => router.push(target),
  })

  // 当草稿与保存的个人资料不一致时，禁止出发
  component.state.name.value = 'Submitted fixture'
  assert.ok(isNavigationFailure(await router.push('/security')))
  assert.equal(router.currentRoute.value.path, '/profile')

  // 在缓慢保存期间保留输入的内容
  const save = component.state.save()
  component.state.name.value = 'Later fixture'
  response.resolve({
    user: { ...user.value, display_name: 'Submitted fixture' },
    login_required: false,
  })
  await save
  assert.equal(component.state.name.value, 'Later fixture')
  assert.equal(component.state.formDraft.dirty.value, true)
  assert.ok(isNavigationFailure(await router.push('/security')))

  // 在用户确认后允许离开
  confirm = true
  await router.push('/security')
  assert.equal(router.currentRoute.value.path, '/security')
  component.close()
})

test('a committed username change opens sign-in without reading the ended session', async () => {
  const user = fixtureAccount({ username: 'previous', admin: true })
  const workspace = accountWorkspace({
    user,
    path: '/profile',
    handlers: {
      /** 确认用户名更改并结束原始会话 */
      patchAccountProfile: ({ body }) => ({
        user: { ...user, username: body.username },
        login_required: true,
      }),
      /** 在确认更改后拒绝读取会话 */
      getAuthSession: () => {
        throw rejection(503, { publicMessage: 'Session unavailable' })
      },
    },
  })

  Object.assign(workspace.globals, merging)
  const page = workspace.mount(profileEditor)
  try {
    page.state.username.value = 'updated'
    await page.state.save()

    assert.equal(workspace.route.path, '/login')
    assert.equal(workspace.route.query.next, '/profile')
    assert.equal(
      workspace.calls.some((call) => call.operation === 'getAuthSession'),
      false,
    )
    assert.equal(workspace.globals.useAccount().user.value, null)
    assert.equal(workspace.globals.useAdmin().user.value, null)
    assert.equal(workspace.notices.at(-1)?.kind, 'success')
    assert.equal(page.state.error.value, '')
  } finally {
    page.close()
  }
})

test('pending editor actions are withdrawn when the owning account signs out', async () => {
  const workspace = accountWorkspace({ path: '/profile' })
  Object.assign(workspace.globals, merging)
  const page = workspace.mount(profileEditor)
  try {
    page.state.name.value = 'Pending edit'
    workspace.globals.useAccount().clear()
    await page.state.save()
    await page.state.removeAvatar()
    await page.state.uploadAvatar({ target: { files: [new Blob(['image'])], value: 'selected' } })
    assert.equal(workspace.calls.length, 0)
    assert.ok(page.state.error.value)
  } finally {
    page.close()
  }
})

test('restoring a notification language leaves a clean profile with no patch to send', async () => {
  const user = fixtureAccount({ profile: { locale: 'en', website: 'https://example.test' } })
  const workspace = accountWorkspace({ user, path: '/profile' })
  Object.assign(workspace.globals, merging)
  const page = workspace.mount(profileEditor)
  try {
    page.state.notificationLocale.value = ''
    assert.equal(page.state.formDraft.dirty.value, true)
    page.state.notificationLocale.value = 'en'
    assert.equal(page.state.formDraft.dirty.value, false)
    await page.state.save()
    assert.equal(workspace.calls.length, 0)
  } finally {
    page.close()
  }
})

test('profile conflicts keep edited fields and save them against the latest stored revision', async () => {
  let stored = fixtureAccount({
    display_name: 'Original fixture',
    username: 'fixture',
    updated_at: '2026-11-20T00:00:00Z',
    profile: {
      locale: 'en',
      given_name: 'Original',
      address: { locality: 'Bath', postal_code: 'BA1' },
    },
  })
  const inputs = []

  const workspace = accountWorkspace({
    user: structuredClone(stored),
    path: '/profile',
    handlers: {
      /** 拒绝过时的编辑，并将每个被接受的更改记录为后续修订 */
      patchAccountProfile({ body }) {
        inputs.push(structuredClone(body))
        const { expected_updated_at, ...changes } = body
        if (expected_updated_at !== stored.updated_at)
          throw rejection(409, { errorCode: 'user_profile_changed' })
        stored = { ...stored, ...changes, updated_at: '2026-11-20T00:02:00Z' }
        return { user: stored, login_required: false }
      },
      /** 提供当前账号及其配置文件版本 */
      getAuthSession: () => ({ user: stored, csrf_token: 'current-proof' }),
    },
  })

  Object.assign(workspace.globals, merging)
  const page = workspace.mount(profileEditor)
  try {
    // 更改名称并移除语言，同时另一个标签页编辑不同的字段
    page.state.name.value = 'Edited fixture'
    page.state.notificationLocale.value = ''
    page.state.profile.value.address.locality = 'York'
    stored = {
      ...stored,
      profile: {
        ...stored.profile,
        given_name: 'Other edit',
        address: { locality: 'Bath', postal_code: 'BA2' },
      },
      updated_at: '2026-11-20T00:01:00Z',
    }
    await page.state.save()
    assert.equal(page.state.competing.value, true)
    assert.equal(stored.display_name, 'Original fixture')
    assert.equal(page.state.name.value, 'Edited fixture')

    await page.state.rebase()
    const combined = { given_name: 'Other edit', address: { locality: 'York', postal_code: 'BA2' } }
    assert.deepEqual(page.state.profile.value, combined)
    assert.equal(page.state.formDraft.dirty.value, true)
    assert.equal(inputs.length, 1)
    await page.state.save()
    assert.deepEqual(inputs[1], {
      expected_updated_at: '2026-11-20T00:01:00Z',
      display_name: 'Edited fixture',
      profile: combined,
    })
    assert.equal(stored.display_name, 'Edited fixture')
    assert.equal(page.state.competing.value, false)
    assert.equal(page.state.formDraft.dirty.value, false)
  } finally {
    page.close()
  }
})

test('removing an avatar advances a profile draft based on the same editable fields', async () => {
  let stored = fixtureAccount({
    updated_at: '2026-11-20T00:00:00Z',
    display_name: 'Original fixture',
    avatar_url: 'https://issuer.example.test/media/avatars/fixture',
  })
  const inputs = []
  let unavailable = true

  const workspace = accountWorkspace({
    user: structuredClone(stored),
    path: '/profile',
    handlers: {
      /** 删除头像并推进版本，但不更改可编辑字段 */
      deleteAccountAvatar() {
        stored = { ...stored, avatar_url: '', updated_at: '2026-11-20T00:01:00Z' }
        return { ok: true }
      },

      /** 捕获后续的个人资料变更 */
      patchAccountProfile({ body }) {
        inputs.push(body)
        stored = { ...stored, display_name: body.display_name, updated_at: '2026-11-20T00:02:00Z' }
        return { user: stored, login_required: false }
      },
      /** 在每次变更后返回存储的个人资料 */
      getAuthSession: () => {
        if (unavailable) throw rejection(503)
        return { user: stored, csrf_token: 'current-proof' }
      },
    },
  })

  Object.assign(workspace.globals, merging)
  const page = workspace.mount(profileEditor)
  try {
    page.state.name.value = 'Preserved edit'
    await page.state.removeAvatar()
    assert.equal(page.state.avatarURL.value, '')
    assert.equal(page.state.error.value, '')
    assert.equal(page.state.refreshNeeded.value, true)

    unavailable = false
    await page.state.refreshProfile()
    assert.equal(page.state.refreshNeeded.value, false)
    assert.equal(
      workspace.calls.filter((call) => call.operation === 'deleteAccountAvatar').length,
      1,
    )
    assert.equal(page.state.name.value, 'Preserved edit')
    await page.state.save()
    assert.deepEqual(inputs, [
      { display_name: 'Preserved edit', expected_updated_at: '2026-11-20T00:01:00Z' },
    ])
  } finally {
    page.close()
  }
})

test('saved profile and avatar changes remain visible when the session read fails', async () => {
  let stored = fixtureAccount({ display_name: 'Previous' })
  const workspace = accountWorkspace({
    user: stored,
    path: '/profile',
    handlers: {
      /** 保存用户提交的个人资料名称 */
      patchAccountProfile({ body }) {
        stored = { ...stored, display_name: body.display_name }
        return { user: stored, login_required: false }
      },

      /** 返回已提交上传的 URL */
      postAccountAvatar: () => ({
        avatar_url: '/media/avatars/updated',
        updated_at: stored.updated_at,
      }),
      /** 每次发生变更后，报告中断的会话数据 */
      getAuthSession: () => {
        throw rejection(503)
      },
    },
  })

  Object.assign(workspace.globals, merging)
  const page = workspace.mount(profileEditor)
  try {
    page.state.name.value = 'Saved name'
    await page.state.save()
    assert.equal(stored.display_name, 'Saved name')
    assert.equal(page.state.formDraft.dirty.value, false)
    assert.ok(page.state.success.value)
    assert.equal(page.state.error.value, '')
    assert.equal(page.state.refreshNeeded.value, true)

    await page.state.uploadAvatar({ target: { files: [new Blob(['image'])], value: 'selected' } })
    assert.equal(page.state.avatarURL.value, '/media/avatars/updated')
    assert.ok(page.state.success.value)
    assert.equal(page.state.error.value, '')
    assert.equal(page.state.refreshNeeded.value, true)
  } finally {
    page.close()
  }
})
