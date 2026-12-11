import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as vue from 'vue'
import { loadSource, mountSetup } from './interaction-harness.mjs'
import {
  accountWorkspace,
  fixtureAccount,
  rejection,
  renewalRequired,
  settle,
} from './account-fixtures.mjs'
import { deferred } from './shell-fixtures.mjs'

const drafts = loadSource('layers/ui/app/composables/useFormDraft.ts', vue)
const merging = loadSource('layers/ui/app/utils/draftRebase.ts')
const components = 'apps/account/app/components/'

/** 拒绝针对过时账号版本进行的保存操作 */
function outdatedVersion() {
  return rejection(409, { errorCode: 'user_profile_changed', publicMessage: 'Profile changed' })
}

/** 读取账号资源清单中选定的测试数据页面 */
function inventoryPage(rows, page = 1) {
  const items = structuredClone(rows.slice((page - 1) * 25, page * 25))
  return { items, total: rows.length, page, page_size: 25 }
}

/** 提供账号资源清单信息，并删除相关记录以进行更新 */
function accountInventories(server) {
  return {
    /** 读取选定的会话页面 */
    getAdminUsersByUidSessions: ({ query }) => inventoryPage(server.sessions, query.page),
    /** 读取应用授权中的选定页面 */
    getAdminUsersByUidApps: ({ query }) => inventoryPage(server.apps, query.page),
    /** 读取链接身份中的选定页面 */
    getAdminUsersByUidIdentities: ({ query }) =>
      inventoryPage(server.platform_identities, query.page),

    /** 从测试数据中移除选定的会话 */
    deleteAdminUsersByUidSessionsById({ params }) {
      server.sessions = server.sessions.filter((row) => row.id !== params.id)
      return {}
    },
    /** 清除 测试数据 账号的所有会话 */
    postAdminUsersByUidLogoutAll() {
      server.sessions = []
      return {}
    },

    /** 移除选定的应用授权 */
    deleteAdminUsersByUidAppsById({ params }) {
      server.apps = server.apps.filter((row) => row.client_id !== params.id)
      return {}
    },
    /** 移除选定的关联身份 */
    deleteAdminUsersByUidIdentitiesById({ params }) {
      server.platform_identities = server.platform_identities.filter((row) => row.id !== params.id)
      return {}
    },
  }
}

/** 提供存储的账号，其个人资料保存需要当前版本 */
function accountServer() {
  const server = {
    user: { uid: 'target', display_name: 'Saved', updated_at: 'revision-1', profile: {} },
    custom_data: {},
    sessions: [],
    apps: [],
    passkeys: [],
    platform_identities: [],
    saves: [],
    held: [],
  }
  /** 读取存储的账号信息 */
  function getAdminUsersByUid() {
    const {
      saves: _saves,
      held: _held,
      sessions,
      apps,
      platform_identities: _identities,
      ...stored
    } = server
    return structuredClone({ ...stored, session_count: sessions.length, app_count: apps.length })
  }

  /** 存储对当前版本所做的个人资料或状态更改 */
  async function patchAdminUsersByUid({ body }) {
    server.saves.push(structuredClone(body))
    await server.held.shift()?.promise
    if ('expected_updated_at' in body && body.expected_updated_at !== server.user.updated_at)
      throw outdatedVersion()
    const { custom_data: custom, expected_updated_at: _expected, ...fields } = body
    const version = `revision-${Number(server.user.updated_at.split('-')[1]) + 1}`
    server.user = { ...server.user, ...fields, updated_at: version }
    if (custom) server.custom_data = custom
    return structuredClone(server.user)
  }
  return {
    server,
    handlers: { ...accountInventories(server), getAdminUsersByUid, patchAdminUsersByUid },
  }
}

/** 使用托管账号编辑器在脚本化账号上构建工作空间 */
function managedAccount(options = {}) {
  const { server, handlers } = accountServer()
  const decisions = []
  const answers = options.answers || []
  const workspace = accountWorkspace({
    user: fixtureAccount({ uid: options.actor ?? 'actor', admin: true }),
    handlers: { ...handlers, ...options.handlers },
    path: '/admin/users/target',
    middleware: 'admin',
  })

  // 加载个人资料模型以及编辑器到工作区辅助工具中
  const globals = {
    ...workspace.globals,
    ...drafts,
    ...merging,

    /** 记录每个请求的决策，并从脚本中给出相应的回答 */
    useConfirmation: () => ({
      /** 回答一个决策，在没有预设答案的情况下进行接受 */
      confirm: async (request) => {
        decisions.push(request)
        return answers.length ? answers.shift() : true
      },
    }),

    ...loadSource('layers/ui/app/composables/useSessionLocation.ts', workspace.globals),
    /** 提供公共配置，允许上传头像 */
    usePublicConfig: () => ({ data: vue.ref({ avatar_upload_enabled: true }) }),
  }
  Object.assign(globals, loadSource('apps/account/app/utils/adminUserProfile.ts', globals))
  Object.assign(globals, loadSource('apps/account/app/composables/useAdminUserEditor.ts', globals))
  Object.assign(globals, loadSource('layers/ui/app/composables/useConfirmedMutation.ts', globals))
  Object.assign(
    globals,
    loadSource('apps/account/app/composables/useAdminUserMutation.ts', globals),
  )

  // 在作用域内创建共享编辑器，以便测试可以对其进行操作
  const scope = vue.effectScope()
  const editor = scope.run(() => globals.useAdminUserEditor(() => 'target'))
  /** 使用共享编辑器挂载账号页面的一个部分 */
  function section(name, props = {}) {
    return mountSetup(`${components}${name}.vue`, globals, { editor, ...props })
  }
  /** 处理共享编辑器 */
  function close() {
    scope.stop()
  }
  return { workspace, globals, server, editor, decisions, section, close }
}

/** 列出工作区中某个操作的所有调用 */
function callsOf(account, operation) {
  return account.workspace.calls.filter((entry) => entry.operation === operation)
}

test('a refresh after a security change keeps the profile draft and advances its version', async () => {
  const account = managedAccount()
  const { editor, server } = account

  try {
    await editor.load()
    editor.draft.display_name = 'Unsaved name'
    editor.draft.custom = '{"pending":true}'
    server.user.updated_at = 'revision-2'
    await editor.load()
    assert.equal(editor.draft.display_name, 'Unsaved name')
    assert.equal(editor.draft.custom, '{"pending":true}')
    assert.equal(editor.dirty, true)
    assert.equal(editor.profileVersion, 'revision-2')

    await editor.save()
    assert.equal(server.saves[0].expected_updated_at, 'revision-2')
    assert.equal(server.saves[0].display_name, 'Unsaved name')
    assert.equal(editor.dirty, false)
  } finally {
    account.close()
  }
})

test('an untouched form and an edit withdrawn during a rejected save preserve the newer profile', async () => {
  const account = managedAccount()
  const { editor, server } = account
  const first = deferred()
  try {
    await editor.load()
    server.user.display_name = 'Their name'
    server.user.updated_at = 'revision-2'
    assert.equal(await editor.save(), false)
    assert.equal(server.saves.length, 0)

    editor.draft.display_name = 'Withdrawn edit'
    server.held.push(first)
    const saving = editor.save()
    await settle()
    editor.draft.display_name = 'Saved'
    first.resolve()
    assert.equal(await saving, false)
    assert.equal(server.saves.length, 1)
    assert.equal(server.user.display_name, 'Their name')
    assert.equal(editor.draft.display_name, 'Their name')
    assert.equal(editor.dirty, false)
  } finally {
    account.close()
  }
})

test('repeated refreshes cannot hide a competing profile change', async () => {
  const account = managedAccount()
  const { editor, server } = account

  try {
    await editor.load()
    editor.draft.display_name = 'My draft'
    server.user.display_name = 'Competing edit'
    server.user.updated_at = 'revision-2'
    await editor.load()
    await editor.load()
    assert.equal(editor.draft.display_name, 'My draft')
    assert.equal(editor.profileVersion, 'revision-1')

    await assert.rejects(editor.save(), (failure) => failure.errorCode === 'user_profile_changed')
    assert.equal(server.saves[0].expected_updated_at, 'revision-1')
    assert.equal(server.saves.length, 1)
    assert.equal(editor.competing, true)
    assert.equal(editor.dirty, true)
  } finally {
    account.close()
  }
})

test('stored administrator data is compared by value whatever its key order, and array order counts', async () => {
  const account = managedAccount()
  const { editor, server } = account

  try {
    await editor.load()
    editor.draft.custom = '{"z":1,"a":{"z":2,"a":[1,2]}}'
    await editor.save()
    editor.draft.display_name = 'Unsaved after save'
    server.custom_data = { a: { a: [1, 2], z: 2 }, z: 1 }
    server.user.updated_at = 'revision-3'
    await editor.load()
    assert.equal(editor.profileVersion, 'revision-3')

    server.custom_data.a.a = [2, 1]
    server.user.updated_at = 'revision-4'
    await editor.load()
    assert.equal(editor.profileVersion, 'revision-3')
    assert.equal(editor.draft.display_name, 'Unsaved after save')
  } finally {
    account.close()
  }
})

test('a save keeps later edits and the next save uses the version the first one returned', async () => {
  const account = managedAccount()
  const { editor, server } = account
  const first = deferred()

  try {
    await editor.load()
    editor.draft.display_name = 'Submitted'
    server.held.push(first)
    const saving = editor.save()
    await settle()
    editor.draft.display_name = 'Later edit'
    editor.draft.custom = '{"later":true}'
    first.resolve()
    await saving
    assert.equal(editor.draft.display_name, 'Later edit')
    assert.equal(editor.draft.custom, '{"later":true}')
    assert.equal(editor.detail.user.updated_at, 'revision-2')
    assert.equal(editor.dirty, true)

    await editor.save()
    assert.equal(server.saves[1].expected_updated_at, 'revision-2')
    assert.equal(server.saves[1].display_name, 'Later edit')
    assert.deepEqual(server.saves[1].custom_data, { later: true })
    assert.equal(editor.dirty, false)
  } finally {
    account.close()
  }
})

test('a save retries independent changes against the new version and retains later typing', async () => {
  const account = managedAccount()
  const { editor, server } = account
  const retry = deferred()

  try {
    await editor.load()
    editor.draft.custom = '{"team":{"size":2}}'
    server.custom_data = { team: { name: 'Operations' } }
    server.user.display_name = 'Their name'
    server.user.updated_at = 'revision-5'
    server.held.push(undefined, retry)
    const saving = editor.save()
    await settle()
    editor.draft.display_name = 'Later edit'
    retry.resolve()
    await saving

    assert.deepEqual(
      server.saves.map((body) => body.expected_updated_at),
      ['revision-1', 'revision-5'],
    )
    assert.equal(server.user.display_name, 'Their name')
    assert.deepEqual(server.custom_data, { team: { size: 2, name: 'Operations' } })
    assert.equal(editor.draft.display_name, 'Later edit')
    assert.equal(editor.competing, false)
    assert.equal(editor.dirty, true)
  } finally {
    account.close()
  }
})

test('a competing profile change can be loaded under the draft and the draft saved afterwards', async () => {
  const account = managedAccount()
  const { editor, server } = account

  try {
    await editor.load()
    editor.draft.display_name = 'My name'
    editor.draft.custom = '{"note":"mine"}'
    server.user = { ...server.user, display_name: 'Their name', phone: '+8613800000000' }
    server.user.updated_at = 'revision-2'
    await assert.rejects(editor.save())
    assert.equal(editor.competing, true)

    await editor.rebase()
    assert.equal(editor.competing, false)
    assert.deepEqual(editor.contested, ['display_name'])
    assert.equal(editor.draft.display_name, 'My name')
    assert.equal(editor.draft.phone, '+8613800000000')
    assert.deepEqual(JSON.parse(editor.draft.custom), { note: 'mine' })
    assert.equal(editor.profileVersion, 'revision-2')
    assert.equal(editor.dirty, true)

    editor.draft.contacts_verified = true
    await editor.save()
    assert.equal(server.saves.at(-1).expected_updated_at, 'revision-2')
    assert.equal(server.user.display_name, 'My name')
    assert.equal(server.user.phone, '+8613800000000')
    assert.deepEqual(server.custom_data, { note: 'mine' })
  } finally {
    account.close()
  }
})

test('conflict recovery retains typing during the read and independent nested edits through the next save', async () => {
  const latest = deferred()
  const original = {
    user: {
      uid: 'target',
      updated_at: 'revision-1',
      profile: { locale: 'en-GB', given_name: 'Original' },
    },
    custom_data: { team: { size: 1, name: 'First' } },
  }
  let reads = 0
  const account = managedAccount({
    handlers: {
      /** 在本地编辑完成之前，保留最新版本 */
      getAdminUsersByUid: () => (reads++ ? latest.promise : structuredClone(original)),
    },
  })
  const { editor, server } = account

  try {
    await editor.load()
    editor.draft.profile.locale = 'zh-CN'
    editor.draft.custom = '{"team":{"size":2,"name":"First"}}'
    const reloading = editor.rebase()
    editor.draft.display_name = 'Typed during the read'

    const stored = structuredClone(original)
    stored.user.updated_at = server.user.updated_at = 'revision-2'
    stored.user.profile.given_name = 'Updated'
    stored.custom_data.team.name = 'Second'
    latest.resolve(stored)
    await reloading
    await editor.save()

    const submitted = server.saves.at(-1)
    assert.equal(submitted.display_name, 'Typed during the read')
    assert.deepEqual(submitted.profile, { locale: 'zh-CN', given_name: 'Updated' })
    assert.deepEqual(submitted.custom_data.team, { size: 2, name: 'Second' })
    assert.deepEqual(editor.contested, [])
  } finally {
    account.close()
  }
})

test('administrator data that is not a JSON object is refused before any request', async () => {
  const account = managedAccount()
  const { editor, server, globals } = account

  try {
    await editor.load()
    editor.draft.custom = '{"open":'
    await assert.rejects(
      editor.save(),
      (failure) =>
        failure.code === globals.ErrCustomDataInvalidJSON.code &&
        failure.cause instanceof SyntaxError,
    )
    editor.draft.custom = '[1]'
    await assert.rejects(editor.save(), (failure) => failure === globals.ErrCustomDataInvalidObject)
    assert.deepEqual(server.saves, [])
  } finally {
    account.close()
  }
})

test('a read begun before a successful profile save cannot restore the previous draft or revision', async () => {
  const late = deferred()
  const original = { user: { uid: 'target', display_name: 'Saved', updated_at: 'revision-1' } }
  let reads = 0
  const account = managedAccount({
    handlers: {
      /** 在个人资料保存完成之前，保留之前的读取内容 */
      getAdminUsersByUid: () => (reads++ ? late.promise : structuredClone(original)),
    },
  })

  const { editor } = account
  try {
    await editor.load()
    const refresh = editor.refresh()
    editor.draft.display_name = 'Updated'
    assert.equal(await editor.save(), true)
    late.resolve(original)
    await refresh
    assert.equal(editor.detail.user.display_name, 'Updated')
    assert.equal(editor.draft.display_name, 'Updated')
    assert.equal(editor.profileVersion, 'revision-2')
  } finally {
    account.close()
  }
})

test('an avatar change is made against the profile version and advances it without touching the draft', async () => {
  const account = managedAccount({
    handlers: {
      /** 存储上传的图像 */
      postAdminUsersByUidAvatar: () => ({ avatar_url: '/avatars/new', updated_at: 'revision-2' }),
      /** 删除存储的图像 */
      deleteAdminUsersByUidAvatar: () => ({ updated_at: 'revision-3' }),
    },
  })
  const { editor } = account

  try {
    await editor.load()
    editor.draft.display_name = 'Unsaved name'
    await editor.uploadAvatar('image')
    assert.equal(editor.detail.user.avatar_url, '/avatars/new')
    assert.equal(editor.profileVersion, 'revision-2')

    await editor.removeAvatar()
    assert.equal(editor.detail.user.avatar_url, '')
    assert.equal(editor.profileVersion, 'revision-3')
    assert.equal(editor.draft.display_name, 'Unsaved name')
    assert.deepEqual(callsOf(account, 'deleteAdminUsersByUidAvatar')[0].params, { uid: 'target' })
  } finally {
    account.close()
  }
})

test('a saved administrator profile retries only its failed session refresh', async () => {
  const account = managedAccount({
    actor: 'target',
    handlers: {
      /** 在存储个人资料后，后续会话读取失败 */
      getAuthSession: () => {
        throw rejection(503)
      },
    },
  })
  const form = account.section('AdminUserProfile')
  try {
    await account.editor.load()
    account.editor.draft.display_name = 'Updated'
    await form.state.save()
    await settle()
    assert.equal(account.server.user.display_name, 'Updated')
    assert.ok(form.state.success.value)
    assert.equal(form.state.error.value, '')
    assert.ok(account.editor.selfRefreshError)

    account.workspace.handlers.getAuthSession = () => ({
      user: account.server.user,
      csrf_token: 'fixture',
    })
    await account.editor.refreshSelf()
    assert.equal(account.editor.selfRefreshError, '')
    assert.equal(account.server.saves.length, 1)
  } finally {
    form.close()
    account.close()
  }
})

test('the profile form keeps its draft through verification and saves only on explicit continuation', async () => {
  let demanded = false
  const account = managedAccount()
  const store = account.workspace.handlers.patchAdminUsersByUid
  account.workspace.handlers.patchAdminUsersByUid = (input) => {
    if (!demanded) {
      demanded = true
      throw renewalRequired()
    }
    return store(input)
  }
  const verification = account.globals.useReauthentication()
  const form = account.section('AdminUserProfile')

  try {
    await account.editor.load()
    account.editor.draft.custom = '{"kept":true}'
    await form.state.save()
    assert.ok(verification.pending.value)
    assert.equal(account.editor.draft.custom, '{"kept":true}')
    assert.equal(account.editor.profileVersion, 'revision-1')

    verification.verified(verification.pending.value)
    assert.equal(account.server.saves.length, 0)
    await verification.resume()
    assert.deepEqual(account.server.saves[0].custom_data, { kept: true })
    assert.equal(form.state.success.value, '用户资料已保存。联系方式变更后，用户需要重新登录。')
  } finally {
    verification.clear()
    form.close()
    account.close()
  }
})

test('profile conflict recovery announces completion only after the interrupted read resumes', async () => {
  const account = managedAccount()
  const form = account.section('AdminUserProfile')
  const verification = account.globals.useReauthentication()
  try {
    await account.editor.load()
    const read = account.workspace.handlers.getAdminUsersByUid
    account.workspace.handlers.getAdminUsersByUid = () => {
      throw renewalRequired()
    }
    await form.state.rebase()
    assert.ok(verification.pending.value)
    assert.equal(form.state.success.value, '')

    account.workspace.handlers.getAdminUsersByUid = read
    verification.verified(verification.pending.value)
    await verification.resume()
    assert.ok(form.state.success.value)
  } finally {
    verification.clear()
    form.close()
    account.close()
  }
})

test('the profile form explains a competing change and reports how many fields both sides changed', async () => {
  const account = managedAccount()
  const form = account.section('AdminUserProfile')

  try {
    await account.editor.load()
    account.editor.draft.display_name = 'My name'
    account.server.user.display_name = 'Their name'
    account.server.user.updated_at = 'revision-2'
    await form.state.save()
    assert.equal(form.state.error.value, 'Profile changed')
    assert.equal(account.editor.competing, true)

    await form.state.rebase()
    assert.match(form.state.success.value, /其中 1 项也被他人修改（display_name）/)
    assert.equal(account.editor.draft.display_name, 'My name')
  } finally {
    form.close()
    account.close()
  }
})

/** 为颁发的初始密码安装一个安全部分，并提供一个持有器 */
function securitySection(account, issue = () => ({ initial_password: 'synthetic-password' })) {
  account.workspace.handlers.postAdminUsersByUidPassword = issue
  const credential = account.globals.useOneTimeCredential()
  const section = account.section('AdminUserSecurity', { credential })
  return { ...section, credential }
}

test('an initial password must be collected before another is issued', async () => {
  const account = managedAccount()
  await account.editor.load()
  const security = securitySection(account)

  try {
    await security.state.resetPassword()
    assert.equal(security.credential.secret.value, 'synthetic-password')
    assert.equal(account.decisions[0].title, '重置密码')

    await security.state.resetPassword()
    assert.equal(callsOf(account, 'postAdminUsersByUidPassword').length, 1)

    security.credential.clear()
    await security.state.resetPassword()
    assert.equal(callsOf(account, 'postAdminUsersByUidPassword').length, 2)
  } finally {
    security.close()
    account.close()
  }
})

test('an issued initial password stays available when the following refresh fails', async () => {
  const account = managedAccount()
  await account.editor.load()
  const security = securitySection(account)
  account.workspace.handlers.getAdminUsersByUid = () => {
    throw renewalRequired()
  }
  const verification = account.globals.useReauthentication()

  try {
    await security.state.resetPassword()
    assert.equal(security.credential.secret.value, 'synthetic-password')
    assert.equal(account.editor.refreshError, 'Verify again')
    assert.equal(security.state.error.value, '')
    assert.ok(security.state.success.value)
    assert.equal(verification.pending.value, null)
  } finally {
    security.close()
    account.close()
  }
})

test('a revoked grant stays successful when both reads fail and retry only reads', async () => {
  const account = managedAccount()
  const { handlers } = account.workspace
  account.server.apps = [{ client_id: 'client-1', name: 'Application', scopes: ['openid'] }]
  await account.editor.load()
  const grants = account.section('AdminUserGrants')
  const grantsRead = handlers.getAdminUsersByUidApps
  const detailRead = handlers.getAdminUsersByUid

  try {
    await grants.state.history.start()
    /** 在撤销操作后，拒绝所有读取操作 */
    function unavailable() {
      throw rejection(503, { publicMessage: 'Read unavailable' })
    }
    handlers.getAdminUsersByUidApps = handlers.getAdminUsersByUid = unavailable
    await grants.state.revoke(grants.state.items.value[0])
    assert.match(grants.state.success.value, /撤销/)
    assert.equal(grants.state.error.value, '')
    assert.equal(grants.state.history.error.value, 'Read unavailable')
    assert.equal(account.editor.refreshError, 'Read unavailable')

    handlers.getAdminUsersByUidApps = grantsRead
    handlers.getAdminUsersByUid = detailRead
    await Promise.all([grants.state.history.retry(), account.editor.refresh()])
    assert.equal(account.editor.detail.app_count, 0)
    assert.equal(grants.state.items.value.length, 0)
    assert.equal(callsOf(account, 'deleteAdminUsersByUidAppsById').length, 1)
  } finally {
    grants.close()
    account.close()
  }
})

test('an initial password that arrives after its page was left is not shown', async () => {
  const issue = deferred()
  const account = managedAccount()
  await account.editor.load()
  const scope = vue.effectScope()
  const credential = scope.run(() => account.globals.useOneTimeCredential())
  account.workspace.handlers.postAdminUsersByUidPassword = () => issue.promise
  const security = account.section('AdminUserSecurity', { credential })

  const pending = security.state.resetPassword()
  await settle()
  assert.equal(credential.issuing.value, true)
  scope.stop()
  security.close()
  issue.resolve({ initial_password: 'late-synthetic-password' })
  await pending
  assert.equal(credential.issuing.value, false)
  assert.equal(credential.secret.value, '')
  account.close()
})

test('a status change keeps the profile draft and granting administrator access asks for the UID', async () => {
  const account = managedAccount({ answers: [true, false, true] })
  await account.editor.load()
  account.editor.draft.display_name = 'Unsaved name'
  const security = securitySection(account)

  try {
    await security.state.updateStatus()
    assert.deepEqual(account.server.saves[0], { disabled: true, expected_updated_at: 'revision-1' })
    assert.equal(account.editor.detail.user.disabled, true)
    assert.equal(account.editor.draft.display_name, 'Unsaved name')
    assert.equal(account.editor.profileVersion, 'revision-2')

    await security.state.updateAdmin()
    assert.equal(account.decisions[1].phrase, 'target')
    assert.equal(account.server.saves.length, 1)

    await security.state.updateAdmin()
    assert.deepEqual(account.server.saves[1], { admin: true, expected_updated_at: 'revision-2' })
  } finally {
    security.close()
    account.close()
  }
})

test('deleting the account asks for its UID and sends the confirmed UID', async () => {
  const account = managedAccount({ answers: [false, true] })
  await account.editor.load()
  const security = securitySection(account)

  try {
    await security.state.removeUser()
    assert.equal(account.decisions[0].phrase, 'target')
    assert.equal(account.decisions[0].danger, true)
    assert.deepEqual(callsOf(account, 'deleteAdminUsersByUid'), [])

    await security.state.removeUser()
    const removal = callsOf(account, 'deleteAdminUsersByUid')[0]
    assert.deepEqual(removal.params, { uid: 'target' })
    assert.deepEqual(removal.body, { confirm_uid: 'target' })
    assert.equal(account.workspace.navigation.at(-1), '/admin/users')
  } finally {
    security.close()
    account.close()
  }
})

test('the admin session list omits the region note when the page has no location', async () => {
  const account = managedAccount()
  account.server.sessions.push({ id: 'session', audience: 'account', method: 'password' })
  const sessions = account.section('AdminUserSessions')
  try {
    await sessions.state.history.start()
    assert.equal(sessions.state.hasRegion.value, false)
    account.server.sessions[0].location = { names: { en: 'London' } }
    await sessions.state.history.refresh()
    assert.equal(sessions.state.hasRegion.value, true)
    assert.equal(sessions.state.locationName(sessions.state.items.value[0].location), 'London')
  } finally {
    sessions.close()
    account.close()
  }
})

test('sessions, application access, identities and factors are revoked through their own operations', async () => {
  const account = managedAccount()
  /** 读取操作首次调用时的路径参数 */
  const params = (operation) => callsOf(account, operation)[0].params

  // 存储每种记录，并列出相关部分
  account.server.sessions = [{ id: 'session-1', audience: 'account', method: 'password' }]
  account.server.apps = [{ client_id: 'client-1', name: 'Application', scopes: ['openid'] }]
  account.server.platform_identities = [{ id: 'identity-1', platform: 'wechat', app_id: 'wx' }]
  account.server.passkeys = [{ id: 'passkey-1', name: 'Laptop' }]
  await account.editor.load()
  const sessions = account.section('AdminUserSessions')
  const grants = account.section('AdminUserGrants')
  const identities = account.section('AdminUserIdentities')
  const factors = account.section('AdminUserFactors')

  try {
    await Promise.all([
      sessions.state.history.start(),
      grants.state.history.start(),
      identities.state.history.start(),
    ])
    await sessions.state.revoke(sessions.state.items.value[0])
    await sessions.state.logoutAll()
    await grants.state.revoke(grants.state.items.value[0])
    await identities.state.unlink(identities.state.items.value[0])
    await factors.state.removeFactor('totp')
    await factors.state.removePasskey(account.editor.detail.passkeys[0])

    // 每次撤销都会为其自身的记录命名
    assert.deepEqual(params('deleteAdminUsersByUidSessionsById'), {
      uid: 'target',
      id: 'session-1',
    })
    assert.deepEqual(params('postAdminUsersByUidLogoutAll'), { uid: 'target' })
    assert.deepEqual(params('deleteAdminUsersByUidAppsById'), { uid: 'target', id: 'client-1' })
    assert.deepEqual(params('deleteAdminUsersByUidIdentitiesById'), {
      uid: 'target',
      id: 'identity-1',
    })
    assert.deepEqual(params('deleteAdminUsersByUidFactorsByKind'), { uid: 'target', kind: 'totp' })
    assert.deepEqual(params('deleteAdminUsersByUidFactorsByKindById'), {
      uid: 'target',
      kind: 'passkey',
      id: 'passkey-1',
    })

    // 每次撤销都被确认为一个危险的决定
    assert.equal(account.decisions.length, 6)
    assert.ok(account.decisions.every((decision) => decision.danger))
    assert.equal(account.decisions[2].title, '撤销「Application」的授权')
    assert.equal(sessions.state.audiences.admin, '管理会话')
  } finally {
    for (const section of [sessions, grants, identities, factors]) section.close()
    account.close()
  }
})

test('a declined revocation sends nothing', async () => {
  const account = managedAccount({ answers: [false] })
  account.server.apps = [{ client_id: 'client-1', name: 'Application', scopes: ['openid'] }]
  await account.editor.load()
  const grants = account.section('AdminUserGrants')

  try {
    await grants.state.history.start()
    await grants.state.revoke(grants.state.items.value[0])
    assert.deepEqual(callsOf(account, 'deleteAdminUsersByUidAppsById'), [])
  } finally {
    grants.close()
    account.close()
  }
})

test('an older grant can be revoked and its last page closes while profile edits remain', async () => {
  const account = managedAccount()
  account.server.apps = Array.from({ length: 26 }, (_, index) => ({
    client_id: `application-${index}`,
    name: `Application ${index}`,
    scopes: ['openid'],
  }))
  await account.editor.load()
  const grants = account.section('AdminUserGrants')

  try {
    account.editor.draft.display_name = 'Unsaved profile'
    await grants.state.history.start()
    await grants.state.history.turn(1)
    assert.equal(grants.state.page.value, 2)
    assert.equal(grants.state.items.value[0].client_id, 'application-25')
    await grants.state.revoke(grants.state.items.value[0])
    assert.equal(grants.state.page.value, 1)
    assert.equal(account.editor.detail.app_count, 25)
    assert.equal(account.editor.draft.display_name, 'Unsaved profile')
  } finally {
    grants.close()
    account.close()
  }
})

test('identifier locks are read on their own and unlocking reads them again', async () => {
  let locked = true
  const account = managedAccount({
    handlers: {
      /** 列出标识符锁，直到其被清除 */
      getAdminUsersByUidLockout: () =>
        locked ? [{ identifier: 'person@example.test', locked: true, remaining_seconds: 90 }] : [],
      /** 解除标识符锁定 */
      postAdminSecurityUnlock: () => {
        locked = false
        return {}
      },
    },
  })
  const locks = mountSetup(`${components}AdminUserLockouts.vue`, account.globals, { uid: 'target' })

  try {
    await locks.state.refresh()
    assert.equal(locks.state.lockouts.value.length, 1)

    await locks.state.unlock('person@example.test')
    assert.deepEqual(callsOf(account, 'postAdminSecurityUnlock')[0].body, {
      identifier: 'person@example.test',
    })
    assert.deepEqual(locks.state.lockouts.value, [])
    assert.equal(locks.state.success.value, '登录标识已解锁。')
  } finally {
    locks.close()
    account.close()
  }
})
