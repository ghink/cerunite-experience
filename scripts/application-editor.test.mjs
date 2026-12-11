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
import { deferred, renderMarkup, standIn, useLocale } from './shell-fixtures.mjs'

const form = loadSource('apps/account/app/utils/applicationForm.ts')
const drafts = loadSource('layers/ui/app/composables/useFormDraft.ts', vue)
const editorSource = 'apps/account/app/components/ApplicationEditor.vue'

/** 描述具有给定差异的存储应用 */
function storedApplication(changes = {}) {
  return {
    revision: 0,
    client_id: 'saved-client',
    application_type: 'spa',
    kind: 'public',
    name: 'Saved application',
    redirect_uris: ['https://example.test/callback'],
    post_logout_redirect_uris: [],
    messaging: { routes: { email: {}, sms: {} } },
    ...changes,
  }
}

/** 将应用编辑器应用于脚本化的操作、决策和导航 */
function applicationEditor(options = {}) {
  const { clientId, handlers = {}, answers = [], query } = options
  const user = fixtureAccount({ admin: true })
  const workspace = accountWorkspace({
    user,
    handlers,
    path: '/admin/clients',
    middleware: 'admin',
    query,
  })
  const navigation = []
  const decisions = []
  const guards = []

  // 将编辑辅助工具和观察提示添加到共享工作区中
  const globals = {
    ...workspace.globals,
    ...drafts,
    ...loadSource('layers/ui/app/utils/draftRebase.ts'),
    /** 提供一个空的应用类别目录 */
    useApplicationTypes: () => vue.ref([]),
    /** 提供不随用户语言偏好变化的文本 */
    useContentText: () => ({
      /** 返回原创内容，保持不变 */
      text: (value) => value,
    }),

    /** 捕获编辑器的每个路由-离开保护 */
    onBeforeRouteLeave: (guard) => guards.push(guard),
    /** 记录每个导航目标 */
    navigateTo: async (target) => navigation.push(target),
    /** 记录每个请求的决策，并从脚本中给出相应的回答 */
    useConfirmation: () => ({
      /** 回答一个决策，在没有预设答案的情况下进行接受 */
      confirm: async (request) => {
        decisions.push(request)
        return answers.length ? answers.shift() : true
      },
    }),
  }

  const component = mountSetup(editorSource, globals, clientId ? { clientId } : {}, {
    '~/utils/applicationForm': form,
  })
  /** 每捕获到一个路由时，都会跳过保护条件，并报告是否允许所有出发 */
  async function leave() {
    for (const guard of guards) if (!(await guard())) return false
    return true
  }
  return { ...component, workspace, navigation, decisions, leave }
}

/** 在挂载的编辑器中以保存的基线打开一个存储的应用 */
async function openStored(editor, application = storedApplication()) {
  editor.state.client.value = application
  editor.state.open(application)
  await vue.nextTick()
}

/** 列出提交给应用操作的内容 */
function submissions(editor) {
  return editor.workspace.calls
    .filter((entry) => ['postAdminClients', 'patchAdminClientsById'].includes(entry.operation))
    .map((entry) => structuredClone(entry.body))
}

test('a stored application becomes one draft and the draft submits the same settings', () => {
  const stored = storedApplication({
    redirect_uris: ['https://example.test/one', 'https://example.test/two'],
    post_logout_redirect_uris: ['https://example.test/bye'],
    frontchannel_logout_session_required: true,
    allow_device_authorization: true,
    kind: 'confidential',
  })
  const draft = form.applicationDraft(stored)
  assert.equal(draft.redirects, 'https://example.test/one\nhttps://example.test/two')
  assert.deepEqual(draft.allowed_scopes, [...form.applicationScopes])
  assert.equal(draft.access_token_seconds, 600)
  assert.deepEqual(draft.messaging.routes, { email: {}, sms: {} })

  const input = form.applicationInput({ ...draft, redirects: ' https://example.test/one \n\n' })
  assert.deepEqual(input.redirect_uris, ['https://example.test/one'])
  assert.deepEqual(input.post_logout_redirect_uris, ['https://example.test/bye'])
  assert.equal('redirects' in input, false)
  assert.equal(input.frontchannel_logout_session_required, false)
  assert.equal(input.allow_device_authorization, false)

  const empty = form.applicationDraft()
  assert.equal(empty.application_type, 'spa')
  assert.equal(empty.name, '')
})

test('a patch holds only changed settings, ignores the order of sets and knows what revokes tokens', () => {
  const saved = form.applicationInput(form.applicationDraft(storedApplication()))
  const renamed = { ...saved, name: 'Renamed', allowed_scopes: [...saved.allowed_scopes].reverse() }
  assert.deepEqual(form.applicationPatch(saved, renamed), { name: 'Renamed' })
  assert.equal(form.changesAuthority({ name: 'Renamed', branding: {} }), false)
  assert.equal(form.changesAuthority({ require_mfa: true }), true)
  assert.deepEqual(form.applicationPatch(saved, { ...saved, mini_program: {} }), {})
})

test('every setting belongs to the section that shows it', () => {
  assert.equal(form.applicationSection('branding.logo_url'), 'branding')
  assert.equal(form.applicationSection('messaging.sms_templates.en.login.parameters'), 'messaging')
  assert.equal(form.applicationSection('allowed_scopes'), 'permissions')
  assert.equal(form.applicationSection('backchannel_logout_uri'), 'logout')
  assert.equal(form.applicationSection('access_token_seconds'), 'security')
  assert.equal(form.applicationSection('redirect_uris'), 'settings')
  assert.equal(form.miniProgramPlatform('alipay_mini'), 'alipay')
  assert.equal(form.miniProgramPlatform('spa'), null)
})

test('public creation opens the saved application without a secret acknowledgement', async () => {
  const created = storedApplication({ client_id: 'created-client' })
  const editor = applicationEditor({
    handlers: {
      /** 根据存储的应用来创建 */
      postAdminClients: () => created,
    },
  })

  try {
    await editor.state.save()
    assert.deepEqual(editor.navigation, ['/admin/clients/created-client'])
    assert.equal(editor.state.createdDestination.value, '')
  } finally {
    editor.close()
  }
})

test('a saved response keeps newer input and leaves it unsaved until a later submission', async () => {
  const first = deferred()
  let requests = 0
  const editor = applicationEditor({
    clientId: 'saved-client',
    answers: [false],
    handlers: {
      /** 保存第一个数据，并响应后续的保存请求 */
      patchAdminClientsById: ({ body }) =>
        ++requests === 1 ? first.promise : storedApplication({ name: body.name }),
    },
  })

  try {
    const state = editor.state
    await openStored(editor)
    state.draft.value.name = 'First submitted name'
    const saving = state.save()
    await settle()
    state.draft.value.name = 'Later draft'
    first.resolve(storedApplication({ name: 'First submitted name' }))
    await saving
    assert.deepEqual(submissions(editor)[0], { name: 'First submitted name', expected_revision: 0 })
    assert.equal(state.draft.value.name, 'Later draft')
    assert.equal(state.formDraft.dirty.value, true)
    assert.equal(await editor.leave(), false)
    assert.equal(editor.decisions[0].message, '还有未保存的修改，确认离开？')

    await state.save()
    await vue.nextTick()
    assert.deepEqual(submissions(editor)[1], { name: 'Later draft', expected_revision: 0 })
    assert.equal(state.formDraft.dirty.value, false)
    assert.equal(await editor.leave(), true)
  } finally {
    editor.close()
  }
})

test('the application category is submitted and counts as an unsaved change', async () => {
  const editor = applicationEditor({ clientId: 'saved-client' })

  try {
    await openStored(editor)
    editor.state.draft.value.application_type = 'native'
    await vue.nextTick()
    assert.equal(editor.state.formDraft.capture().input.application_type, 'native')
    assert.equal(editor.state.formDraft.dirty.value, true)
  } finally {
    editor.close()
  }
})

test('the category sets the client kind and the code proof default of a new application', async () => {
  const editor = applicationEditor()

  try {
    editor.state.open()
    await vue.nextTick()
    editor.state.draft.value.application_type = 'traditional_web'
    await vue.nextTick()
    assert.equal(editor.state.draft.value.kind, 'confidential')
    assert.equal(editor.state.draft.value.allow_without_pkce, true)

    editor.state.draft.value.application_type = 'native'
    await vue.nextTick()
    assert.equal(editor.state.draft.value.kind, 'public')
    assert.equal(editor.state.draft.value.allow_without_pkce, false)
  } finally {
    editor.close()
  }
})

test('creation keeps later edits without leaving the page or creating the application twice', async () => {
  const first = deferred()
  const editor = applicationEditor({
    handlers: {
      /** 保存创建状态，直到测试将其释放 */
      postAdminClients: () => first.promise,
      /** 响应后续的保存操作 */
      patchAdminClientsById: ({ body }) => storedApplication({ name: body.name }),
    },
  })

  try {
    const state = editor.state
    state.open()
    await vue.nextTick()
    state.draft.value.name = 'Submitted name'
    const saving = state.save()
    await settle()
    state.draft.value.name = 'Later draft'
    first.resolve(storedApplication({ name: 'Submitted name' }))
    await saving
    assert.equal(state.draft.value.name, 'Later draft')
    assert.equal(state.creating.value, false)
    assert.deepEqual(editor.navigation, [])

    await state.save()
    const saves = editor.workspace.calls.filter(
      (entry) => entry.operation.endsWith('Clients') || entry.operation === 'patchAdminClientsById',
    )
    assert.deepEqual(
      saves.map((entry) => entry.operation),
      ['postAdminClients', 'patchAdminClientsById'],
    )
    assert.deepEqual(saves[1].params, { id: 'saved-client' })
    assert.deepEqual(editor.navigation, ['/admin/clients/saved-client'])
  } finally {
    editor.close()
  }
})

test('a save interrupted for verification keeps the draft and continues only when asked', async () => {
  let requests = 0
  const editor = applicationEditor({
    clientId: 'saved-client',
    handlers: {
      /** 要求验证第一次保存，并接受第二次保存 */
      patchAdminClientsById: ({ body }) => {
        if (++requests === 1) throw renewalRequired()
        return storedApplication({ name: body.name })
      },
    },
  })
  const verification = editor.workspace.globals.useReauthentication()

  try {
    await openStored(editor)
    editor.state.draft.value.name = 'Edited application'
    await editor.state.save()
    assert.equal(editor.state.draft.value.name, 'Edited application')
    assert.equal(editor.state.formDraft.dirty.value, true)
    assert.ok(verification.pending.value)

    verification.verified(verification.pending.value)
    assert.equal(requests, 1)
    await verification.resume()
    await vue.nextTick()
    assert.equal(requests, 2)
    assert.equal(editor.state.formDraft.dirty.value, false)
  } finally {
    verification.clear()
    editor.close()
  }
})

test('a later save on the creation page keeps the first secret until it is acknowledged', async () => {
  const first = deferred()
  const confidential = { kind: 'confidential', application_type: 'traditional_web' }
  const editor = applicationEditor({
    handlers: {
      /** 保存创建状态，直到测试将其释放 */
      postAdminClients: () => first.promise,
      /** 响应后续的保存操作 */
      patchAdminClientsById: ({ body }) => storedApplication({ ...confidential, name: body.name }),
    },
  })

  try {
    // 在后续编辑后接收一次性密钥
    const state = editor.state
    state.open()
    state.draft.value.application_type = 'traditional_web'
    await vue.nextTick()
    state.draft.value.name = 'Submitted name'
    const saving = state.save()
    await settle()
    state.draft.value.name = 'Later draft'
    first.resolve(
      storedApplication({
        ...confidential,
        name: 'Submitted name',
        client_secret: 'synthetic-secret',
      }),
    )
    await saving
    assert.equal(state.createdDestination.value, '')
    assert.equal(state.secret.value, 'synthetic-secret')

    // 在确认之前，请保持秘密
    await state.save()
    assert.equal(state.createdDestination.value, '/admin/clients/saved-client')
    assert.deepEqual(editor.navigation, [])
    assert.equal(state.secret.value, 'synthetic-secret')
    await state.closeSecret()
    assert.deepEqual(editor.navigation, ['/admin/clients/saved-client'])
  } finally {
    editor.close()
  }
})

test('a category change keeps the saved mini-program platform and a declined discard stops the save', async () => {
  const editor = applicationEditor({ clientId: 'saved-client', answers: [false] })

  try {
    await openStored(editor, storedApplication({ application_type: 'wechat_mini' }))
    editor.state.miniEditor.value = { dirty: true }
    editor.state.draft.value.application_type = 'alipay_mini'
    await vue.nextTick()
    assert.equal(editor.state.savedMiniPlatform.value, 'wechat')

    await editor.state.save()
    assert.deepEqual(submissions(editor), [])
    assert.equal(editor.decisions[0].title, '更改应用类型')
    assert.equal(editor.state.savedMiniPlatform.value, 'wechat')
    assert.equal(editor.state.formDraft.dirty.value, true)
  } finally {
    editor.close()
  }
})

test('a policy change keeps an explicit false and an emptied list and asks before revoking tokens', async () => {
  const editor = applicationEditor({
    clientId: 'saved-client',
    handlers: {
      /** 保存时，会携带存储的应用及其更改信息 */
      patchAdminClientsById: ({ body }) => storedApplication(body),
    },
  })

  try {
    const state = editor.state
    await openStored(
      editor,
      storedApplication({
        disabled: true,
        post_logout_redirect_uris: ['https://example.test/bye'],
      }),
    )
    state.draft.value.disabled = false
    state.draft.value.logoutRedirects = ''
    assert.equal(state.revokesTokens.value, true)

    await state.save()
    assert.deepEqual(submissions(editor), [
      { post_logout_redirect_uris: [], disabled: false, expected_revision: 0 },
    ])
    assert.equal(editor.decisions[0].title, '保存登录与令牌策略')
    assert.equal(editor.decisions[0].danger, true)
  } finally {
    editor.close()
  }
})

test('reordering callback addresses is not a change', async () => {
  const editor = applicationEditor({ clientId: 'saved-client' })

  try {
    const state = editor.state
    await openStored(
      editor,
      storedApplication({
        redirect_uris: ['https://example.test/one', 'https://example.test/two'],
      }),
    )
    state.draft.value.redirects = 'https://example.test/two\nhttps://example.test/one'
    assert.equal(state.revokesTokens.value, false)

    await state.save()
    assert.deepEqual(submissions(editor), [])
    assert.equal(state.formDraft.dirty.value, false)
  } finally {
    editor.close()
  }
})

/** 描述了一个存储的应用，该应用拥有自己的短信验证码登录模板 */
function applicationWithTemplate() {
  const login = {
    template_id: 'T-login',
    sign_name: 'Fixture',
    parameters: { code: '{{code}}' },
    parameter_order: ['code'],
  }
  const messaging = {
    routes: { email: {}, sms: {} },
    code_mail_templates: null,
    sms_templates: { en: { login } },
  }
  return storedApplication({ messaging })
}

/** 使用短信模板打开一个应用，并连接其消息部分的参数文本 */
async function openWithParameterText(editor) {
  await openStored(editor, applicationWithTemplate())
  const parameters = vue.reactive({
    mappings: { 'en.login': '{\n  "code": "{{code}}"\n}' },
    orders: { 'en.login': 'code' },
  })
  editor.state.messagingEditor.value = { parameters }
  await vue.nextTick()
  await vue.nextTick()
  return parameters
}

test('edited SMS parameter text is submitted as parameters and leaves the draft as it was', async () => {
  const editor = applicationEditor({
    clientId: 'saved-client',
    handlers: {
      /** 保存时，会携带存储的应用及其更改信息 */
      patchAdminClientsById: ({ body }) => ({ ...applicationWithTemplate(), ...body }),
    },
  })

  try {
    const state = editor.state
    const parameters = await openWithParameterText(editor)
    assert.equal(state.formDraft.dirty.value, false)
    await state.save()
    assert.deepEqual(submissions(editor), [])

    // 表单文本重新排版后算作一次编辑，服务器上的值保持不变
    parameters.mappings['en.login'] = '{"code":"{{code}}"}'
    assert.equal(state.formDraft.dirty.value, true)
    await state.save()
    assert.deepEqual(submissions(editor), [])
    assert.equal(state.formDraft.dirty.value, false)

    // 新的参数仅通过消息设置发送
    parameters.mappings['en.login'] = '{"code":"{{code}}","ttl":"{{minutes}}"}'
    parameters.orders['en.login'] = 'code, ttl'
    assert.equal(state.revokesTokens.value, false)
    await state.save()
    const [sent] = submissions(editor)
    assert.deepEqual(Object.keys(sent), ['messaging', 'expected_revision'])
    assert.deepEqual(sent.messaging.sms_templates.en.login.parameters, {
      code: '{{code}}',
      ttl: '{{minutes}}',
    })
    assert.deepEqual(sent.messaging.sms_templates.en.login.parameter_order, ['code', 'ttl'])
    assert.deepEqual(editor.decisions, [])
  } finally {
    editor.close()
  }
})

test('SMS parameter text that is not a mapping names its field and sends nothing', async () => {
  const editor = applicationEditor({ clientId: 'saved-client' })

  try {
    const state = editor.state
    const parameters = await openWithParameterText(editor)
    parameters.mappings['en.login'] = '{broken'
    await state.save()
    assert.deepEqual(submissions(editor), [])
    assert.equal(state.error.value, '短信参数映射必须是 JSON 对象，名称和变量值均为字符串。')
    assert.equal(state.selectedTab.value, 'messaging')
    assert.equal(state.formDraft.dirty.value, true)
    assert.deepEqual(state.draft.value.messaging.sms_templates.en.login.parameters, {
      code: '{{code}}',
    })
  } finally {
    editor.close()
  }
})

test('parameter text restored after a save that kept newer input is submitted again', async () => {
  const first = deferred()
  let requests = 0
  const editor = applicationEditor({
    clientId: 'saved-client',
    handlers: {
      /** 保存第一个数据，并响应后续的保存请求 */
      patchAdminClientsById: ({ body }) =>
        ++requests === 1 ? first.promise : { ...applicationWithTemplate(), ...body },
    },
  })

  try {
    const state = editor.state
    const parameters = await openWithParameterText(editor)
    const original = parameters.mappings['en.login']
    parameters.mappings['en.login'] = '{"code":"{{code}}","ttl":"{{minutes}}"}'
    const saving = state.save()
    await settle()

    // 在保存过程中返回到第一个文本
    parameters.mappings['en.login'] = original
    first.resolve(applicationWithTemplate())
    await saving
    assert.equal(state.formDraft.dirty.value, true)
    await state.save()
    assert.equal(submissions(editor).length, 2)
    assert.deepEqual(submissions(editor)[1].messaging.sms_templates.en.login.parameters, {
      code: '{{code}}',
    })
    assert.equal(state.formDraft.dirty.value, false)
  } finally {
    editor.close()
  }
})

test('declining a policy change keeps the draft and sends nothing', async () => {
  const editor = applicationEditor({ clientId: 'saved-client', answers: [false] })

  try {
    const state = editor.state
    await openStored(editor)
    state.draft.value.require_mfa = true
    await state.save()
    assert.equal(editor.decisions.length, 1)
    assert.deepEqual(submissions(editor), [])
    assert.equal(state.draft.value.require_mfa, true)
    assert.equal(state.formDraft.dirty.value, true)
    assert.equal(state.success.value, '')
  } finally {
    editor.close()
  }
})

test('the section the address names is opened when the application offers it', async () => {
  const cases = [
    [storedApplication({ application_type: 'wechat_mini' }), 'mini', 'mini'],
    [storedApplication(), 'mini', 'settings'],
    [storedApplication(), 'logout', 'logout'],
    [null, 'integration', 'settings'],
    [null, 'branding', 'branding'],
  ]

  for (const [application, tab, shown] of cases) {
    const editor = applicationEditor({
      clientId: application?.client_id,
      query: { tab },
      handlers: {
        /** 读取存储的应用程序 */
        getAdminClientsById: () => application,
      },
    })
    try {
      assert.equal(editor.state.selectedTab.value, tab)
      await editor.state.load()
      await settle()
      assert.equal(editor.state.selectedTab.value, shown, `${application?.application_type}:${tab}`)

      // 选择后的某一部分被写入到地址中，但该地址没有历史记录
      editor.state.selectedTab.value = 'security'
      await settle()
      assert.equal(editor.workspace.route.query.tab, 'security')
    } finally {
      editor.close()
    }
  }
})

test('a stale application draft merges independent translations and callbacks before saving', async () => {
  const latest = storedApplication({
    revision: 1,
    name_i18n: { de: 'Neu', fr: 'Avant' },
    redirect_uris: ['https://example.test/callback', 'https://one.example.test/return'],
  })
  const editor = applicationEditor({
    clientId: latest.client_id,
    handlers: {
      /** 返回由其他管理员保存的应用程序 */
      getAdminClientsById: () => latest,
      /** 仅接受基于最新版本的保存操作 */
      patchAdminClientsById: ({ body }) => {
        if (body.expected_revision !== latest.revision)
          throw rejection(409, { errorCode: 'application_changed' })
        return { ...latest, ...body, revision: 2 }
      },
    },
  })

  // 保持丢失的表单开放，直到其管理员审查其他保存的版本
  try {
    await openStored(editor, storedApplication({ name_i18n: { de: 'Alt', fr: 'Avant' } }))
    editor.state.draft.value.name_i18n.fr = 'Après'
    editor.state.draft.value.redirects += '\nhttps://two.example.test/return'
    await editor.state.save()
    assert.equal(editor.state.outdated.value, true)

    // 在接受新版本之前，请先审查合并后的回调
    await editor.state.rebase()
    assert.equal(submissions(editor).length, 1)
    await editor.state.save()
    assert.deepEqual(submissions(editor)[1], {
      name_i18n: { de: 'Neu', fr: 'Après' },
      redirect_uris: [...latest.redirect_uris, 'https://two.example.test/return'],
      expected_revision: 1,
    })
  } finally {
    editor.close()
  }
})

test('rotating the secret asks for the application name and is unavailable while a secret awaits collection', async () => {
  const rotation = deferred()
  const editor = applicationEditor({
    clientId: 'saved-client',
    handlers: {
      /** 颁发替换密钥 */
      postAdminClientsByIdRotateSecret: () => rotation.promise,
    },
  })
  const application = storedApplication({ kind: 'confidential' })

  try {
    await openStored(editor, application)
    const rotating = editor.state.rotate(application)
    await settle()
    await editor.workspace.leave()
    assert.equal(editor.workspace.decisions.length, 1)
    assert.equal(editor.state.secret.value, '')
    rotation.resolve({ client_secret: 'rotated-secret' })
    await rotating
    assert.equal(editor.decisions[0].phrase, 'Saved application')
    assert.equal(editor.decisions[0].danger, true)
    assert.equal(editor.state.secret.value, 'rotated-secret')
    assert.equal(editor.state.secretClient.value, 'saved-client')

    await editor.state.rotate(application)
    assert.equal(editor.decisions.length, 1)
    assert.equal(editor.state.secret.value, 'rotated-secret')
  } finally {
    editor.close()
  }
})

test('removing the application asks for its name and a declined removal changes nothing', async () => {
  const editor = applicationEditor({ clientId: 'saved-client', answers: [false, true] })
  const application = storedApplication()
  /** 列出了迄今为止发送的移除项 */
  const removals = () =>
    editor.workspace.calls.filter((entry) => entry.operation === 'deleteAdminClientsById')

  try {
    await openStored(editor, application)
    await editor.state.remove(application)
    assert.equal(editor.decisions[0].phrase, 'Saved application')
    assert.deepEqual(removals(), [])

    editor.workspace.globals.useListReturn('/admin/clients').remember('/admin/clients?tab=spa')
    await editor.state.remove(application)
    assert.deepEqual(removals()[0].params, { id: 'saved-client' })
    assert.deepEqual(editor.navigation, ['/admin/clients?tab=spa'])
  } finally {
    editor.close()
  }
})

/** 为草稿中的一个编辑器区域渲染替代子组件 */
function renderSection(name, draft, props = {}, overrides = {}) {
  const globals = {
    useLocale,
    /** 评估一次翻译后的值表 */
    useTranslated: (factory) => factory(),
    /** 提供不随用户语言偏好变化的文本 */
    useContentText: () => ({
      /** 返回原创内容，保持不变 */
      text: (value) => value,
    }),
    /** 提供应用类别 */
    useApplicationTypes: () => vue.ref([{ id: 'spa', label: 'Single-page application' }]),
    ...loadSource('layers/ui/app/composables/useApplicationScopes.ts', { ...vue, useLocale }),

    /** 提供公共 API 地址 */
    useRuntimeConfig: () => ({ public: { apiBase: 'https://issuer.example.test' } }),
    ...overrides,
  }

  // 渲染此区域时用测试组件替代其子组件
  const children = {
    LocalisedTextInput: standIn('input'),
    ApplicationIdentity: standIn('figure'),
    AppIcon: standIn('i'),
  }
  const source = `apps/account/app/components/${name}.vue`
  return renderMarkup(source, globals, { modelValue: draft, ...props }, children, {
    '~/utils/applicationForm': form,
  })
}

test('each section shows the settings of the shared draft under their validation names', async () => {
  const draft = form.applicationDraft(
    storedApplication({
      kind: 'confidential',
      branding: { dark_logo_url: 'https://example.test/dark.png' },
      frontchannel_logout_uri: 'https://example.test/out',
    }),
  )

  const general = await renderSection('ApplicationGeneralSection', draft, { creating: false })
  assert.match(general, /data-validation-field="redirect_uris"[^>]*required/)
  assert.match(general, /https:\/\/example\.test\/callback/)

  const security = await renderSection('ApplicationSecuritySection', draft)
  assert.match(security, /data-validation-field="access_token_seconds"[^>]*min="60"[^>]*max="3600"/)
  assert.match(security, /data-validation-field="allow_without_pkce"/)
  assert.doesNotMatch(security, /data-validation-field="allow_device_authorization"/)

  const scopes = await renderSection('ApplicationScopesSection', draft)
  assert.equal(scopes.match(/data-validation-field="allowed_scopes"/g).length, 6)

  const branding = await renderSection(
    'ApplicationBrandingSection',
    draft,
    {},
    {
      /** 在深色后台查看另一种背景的预览 */
      useTheme: () => ({ resolved: vue.ref('dark') }),
    },
  )
  assert.match(branding, /data-validation-field="branding\.privacy_url"/)
  assert.match(branding, /Saved application/)

  const logout = await renderSection('ApplicationLogoutSection', draft)
  assert.match(logout, /value="https:\/\/example\.test\/out"/)
  assert.match(logout, /data-validation-field="backchannel_logout_session_required"[^>]*disabled/)
})

test('the connection guide lists the advertised issuer and every registered callback', async () => {
  const application = storedApplication({
    kind: 'confidential',
    redirect_uris: ['https://example.test/one', 'https://example.test/two'],
  })
  const advertised = {
    issuer: 'https://public.example.test',
    authorization_endpoint: 'https://public.example.test/authorize',
    token_endpoint: 'https://public.example.test/token',
    jwks_uri: 'https://public.example.test/keys',
  }

  const guide = await renderSection(
    'ApplicationIntegrationGuide',
    undefined,
    { application },
    {
      /** 从地址与签发方不同的代理处获取的发现信息 */
      useLatestQuery: () => ({
        data: vue.ref(advertised),
        loading: vue.ref(false),
        error: vue.ref(''),
      }),
      /** 为渲染的指南提供闲置的副本反馈 */
      useFeedback: () => ({ error: vue.ref(''), success: vue.ref('') }),
    },
  )

  assert.match(guide, /https:\/\/issuer\.example\.test\/\.well-known\/openid-configuration/)
  assert.match(guide, /https:\/\/public\.example\.test\/token/)
  assert.match(guide, /https:\/\/public\.example\.test\/keys/)
  assert.match(guide, /aria-label="复制 Issuer"/)
  assert.match(guide, /saved-client/)
  assert.match(guide, /https:\/\/example\.test\/one/)
  assert.match(guide, /https:\/\/example\.test\/two/)
  assert.match(guide, /请妥善保管应用密钥/)
})

test('sign-out notification pages can be retried to diagnose an older delivery failure', async () => {
  let failing = false
  const delivered = { state: 'delivered', attempts: 1, last_result: 'ok', updated_at: '' }
  const older = { ...delivered, id: 1, state: 'failed', last_result: 'timeout' }

  const workspace = accountWorkspace({
    user: fixtureAccount({ admin: true }),
    middleware: 'admin',
    handlers: {
      /** 返回一页的交付记录或选定的失败信息 */
      getAdminClientsByIdLogoutDeliveries: ({ query: { page } }) => {
        if (failing) throw rejection(503, { publicMessage: 'Unavailable' })
        const items =
          page === 1
            ? Array.from({ length: 25 }, (_, i) => ({ ...delivered, id: 26 - i }))
            : [older]
        return { items, total: 26, page, page_size: 25 }
      },
    },
  })
  const list = workspace.mount('apps/account/app/components/ApplicationLogoutDeliveries.vue', {
    clientId: 'saved-client',
  })

  try {
    await list.state.history.start()
    assert.deepEqual(workspace.calls.at(-1).params, { id: 'saved-client' })
    assert.equal(list.state.deliveries.value[0].state, 'delivered')
    assert.equal(list.state.states.delivered, '已送达')

    failing = true
    await list.state.history.turn(1)
    assert.equal(list.state.error.value, 'Unavailable')
    assert.equal(list.state.history.page.value, 1)

    failing = false
    await list.state.history.retry()
    assert.deepEqual(workspace.calls.at(-1).query, { page: 2 })
    assert.deepEqual(list.state.deliveries.value, [older])
    assert.equal(list.state.history.hasNext.value, false)
  } finally {
    list.close()
  }
})
