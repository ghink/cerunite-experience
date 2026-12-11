import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as vue from 'vue'
import { loadSource, mountInstance, mountSetup } from './interaction-harness.mjs'
import { accountWorkspace, fixtureAccount, operations } from './account-fixtures.mjs'
import { renderMarkup, standIn, useLocale } from './shell-fixtures.mjs'

const failures = loadSource('layers/ui/app/composables/useInterfaceErrors.ts', { useLocale })
const templates = loadSource('layers/ui/app/utils/messageTemplates.ts', failures)
const drafts = loadSource('layers/ui/app/composables/useFormDraft.ts', vue)
const validity = loadSource('layers/ui/app/composables/inputValidity.ts')
const { codePointLimit } = validity
const purposes = loadSource('layers/ui/app/composables/useMessagePurposes.ts', {
  ...vue,
  ...templates,
  useLocale,
})
const imports = {
  '../composables/inputValidity': validity,
  '../i18n/runtime': loadSource('layers/ui/app/i18n/runtime.ts'),
  '../utils/messageTemplates': templates,
  '~/utils/messageSettings': loadSource('apps/account/app/utils/messageSettings.ts'),
}
const components = 'layers/ui/app/components/'
const everyPurpose = [...templates.messagePurposes]

/** 描述了一种存储的短信模板，具有给定的差异 */
function storedTemplate(changes = {}) {
  return {
    template_id: 'T-login',
    sign_name: 'Fixture',
    parameters: { code: '{{code}}' },
    parameter_order: ['code'],
    ...changes,
  }
}

/** 描述了一个包含一封电子邮件和一种短信语言的实例设置 */
function storedSettings(revision = 4) {
  return {
    revision,
    default_locale: 'en',
    message_routes: { email: {}, sms: {} },
    message_priority: { email: [], sms: [] },
    code_mail_templates: { en: { subject: 'Code', body: '{{code}}' } },
    sms_templates: {
      en: Object.fromEntries(everyPurpose.map((purpose) => [purpose, storedTemplate()])),
    },
    security_notifications: false,
    security_notifications_sms: false,
  }
}

/** 构建了一个管理员工作区，该工作区还提供了消息用途和表单草稿功能 */
function messagingWorkspace(handlers = {}) {
  const workspace = accountWorkspace({
    user: fixtureAccount({ admin: true }),
    handlers,
    path: '/admin/messaging',
    middleware: 'admin',
  })
  Object.assign(workspace.globals, purposes, drafts)
  return workspace
}

/** 将层组件挂载为真实实例，其模型会更新给定的绑定 */
function boundInstance(workspace, name, models, props = {}) {
  const bound = vue.reactive({ ...models, ...props })
  const listeners = Object.fromEntries(
    Object.keys(models).map((model) => [`update:${model}`, (value) => (bound[model] = value)]),
  )
  const instance = mountInstance(
    `${['MessageRoutesEditor', 'ApplicationMessagingEditor'].includes(name) ? 'apps/account/app/components/' : components}${name}.vue`,
    workspace.globals,
    bound,
    imports,
    listeners,
  )
  return { ...instance, bound }
}

test('stored templates become parameter text and return as parameters without changing the input', () => {
  const stored = {
    en: {
      login: storedTemplate(),
      reset: storedTemplate({ parameters: null, parameter_order: null }),
    },
  }
  const text = templates.parameterDrafts(stored)
  assert.equal(text.mappings['en.login'], '{\n  "code": "{{code}}"\n}')
  assert.equal(text.orders['en.login'], 'code')
  assert.equal(text.mappings['en.reset'], '{}')
  assert.equal(text.orders['en.reset'], '')

  // 应用修改后的内容，并确认存储的模板保持不变
  text.mappings['en.login'] = '{"code":"{{code}}","ttl":"{{minutes}}"}'
  text.orders['en.login'] = ' code , ttl ,'
  const before = JSON.stringify(stored)
  const resolved = templates.templatesWithParameters(stored, text, 'sms_templates')
  assert.equal(JSON.stringify(stored), before)
  assert.deepEqual(resolved.en.login, {
    template_id: 'T-login',
    sign_name: 'Fixture',
    parameters: { code: '{{code}}', ttl: '{{minutes}}' },
    parameter_order: ['code', 'ttl'],
  })
  assert.deepEqual(resolved.en.reset.parameters, {})
  assert.deepEqual(resolved.en.reset.parameter_order, [])
  assert.equal(templates.templatesWithParameters(null, text, 'sms_templates'), null)
})

test('a template without parameter text keeps its stored parameters', () => {
  const stored = { en: { login: storedTemplate() } }
  const none = { mappings: {}, orders: {} }
  const resolved = templates.templatesWithParameters(stored, none, 'sms_templates')
  assert.deepEqual(resolved.en.login.parameters, { code: '{{code}}' })
  assert.deepEqual(resolved.en.login.parameter_order, ['code'])
  assert.notEqual(resolved.en.login, stored.en.login)
})

test('an emptied mapping is an empty mapping and any other invalid text names its field', () => {
  const field = 'sms_templates.en.login.parameters'
  for (const text of ['', '   ', undefined])
    assert.deepEqual(templates.parseParameterMapping(text, field), {})

  for (const text of ['{broken', '[]', '"text"', 'null', '{"code":1}', '{"code":{"a":"b"}}'])
    assert.throws(
      () => templates.parseParameterMapping(text, field),
      (failure) =>
        failure instanceof failures.InterfaceError &&
        failure.code === failures.ErrSMSMappingInvalid.code &&
        failure.field === field,
      text,
    )
})

test('every message purpose has a name and an empty template for a new language', () => {
  const scope = vue.effectScope()
  const named = scope.run(() => purposes.useMessagePurposes())
  assert.deepEqual(
    named.value.map((purpose) => purpose.id),
    everyPurpose,
  )
  assert.ok(named.value.every((purpose) => purpose.label))
  assert.deepEqual(Object.keys(templates.emptySmsTemplates()), everyPurpose)
  scope.stop()
})

test('the SMS editor adds and removes a language together with its parameter text', async () => {
  const stored = storedSettings().sms_templates
  const text = templates.parameterDrafts(stored)
  const editor = boundInstance(
    messagingWorkspace(),
    'SmsTemplatesEditor',
    { modelValue: stored, mappings: text.mappings, orders: text.orders, locale: 'en' },
    { prefix: 'sms_templates' },
  )

  try {
    const { state, bound } = editor
    state.add('fr')
    assert.deepEqual(Object.keys(bound.modelValue.fr), everyPurpose)
    assert.equal(bound.mappings['fr.security'], '{}')
    assert.equal(bound.orders['fr.security'], '')

    // 移除第一种语言后使用剩余语言
    state.remove('en')
    await vue.nextTick()
    assert.deepEqual(Object.keys(bound.modelValue), ['fr'])
    assert.equal(bound.locale, 'fr')
    assert.deepEqual(
      Object.keys(bound.mappings).filter((key) => key.startsWith('en.')),
      [],
    )
    assert.deepEqual(
      Object.keys(bound.orders).filter((key) => key.startsWith('en.')),
      [],
    )

    state.remove('fr')
    assert.deepEqual(Object.keys(bound.modelValue), ['fr'])
  } finally {
    editor.close()
  }
})

test('the email editor keeps the fixed language and the last language', async () => {
  const editor = boundInstance(
    messagingWorkspace(),
    'MailTemplatesEditor',
    {
      modelValue: { en: { subject: 'Code', body: '{{code}}' }, fr: { subject: 'Code', body: '' } },
      locale: 'en',
    },
    { prefix: 'code_mail_templates', fixedLocale: 'en' },
  )

  try {
    const { state, bound } = editor
    assert.equal(state.removable.value, false)
    state.remove('en')
    assert.deepEqual(Object.keys(bound.modelValue), ['en', 'fr'])

    // 移除另一种语言后恢复固定语言
    bound.locale = 'fr'
    await vue.nextTick()
    assert.equal(state.removable.value, true)
    state.remove('fr')
    await vue.nextTick()
    assert.deepEqual(Object.keys(bound.modelValue), ['en'])
    assert.equal(bound.locale, 'en')

    state.add('ja')
    assert.deepEqual(bound.modelValue.ja, { subject: '', body: '' })
    bound.fixedLocale = undefined
    bound.locale = 'ja'
    await vue.nextTick()
    state.remove('ja')
    await vue.nextTick()
    state.remove('en')
    assert.deepEqual(Object.keys(bound.modelValue), ['en'])
  } finally {
    editor.close()
  }
})

/** 渲染一个模板编辑器，其语言选择采用替代方案 */
function renderEditor(name, props) {
  const globals = { useLocale, codePointLimit, ...purposes }
  const children = { ContentLanguageSelect: standIn('fieldset') }
  return renderMarkup(
    `${['MessageRoutesEditor', 'ApplicationMessagingEditor'].includes(name) ? 'apps/account/app/components/' : components}${name}.vue`,
    globals,
    props,
    children,
    imports,
  )
}

test('both template editors show their fields under the validation names of their owner', async () => {
  const settings = storedSettings()
  const text = templates.parameterDrafts(settings.sms_templates)
  const sms = await renderEditor('SmsTemplatesEditor', {
    modelValue: settings.sms_templates,
    mappings: text.mappings,
    orders: text.orders,
    locale: 'en',
    prefix: 'messaging.sms_templates',
  })
  assert.match(sms, /data-validation-group="messaging\.sms_templates"/)
  for (const purpose of everyPurpose)
    for (const member of ['template_id', 'sign_name', 'parameters', 'parameter_order']) {
      const name = `messaging.sms_templates.en.${purpose}.${member}`
      assert.ok(sms.includes(`data-validation-field="${name}"`), name)
    }

  // 电子邮件编辑器定义的变量名称与服务器实际使用的变量名称完全一致
  const mail = await renderEditor('MailTemplatesEditor', {
    modelValue: settings.code_mail_templates,
    locale: 'en',
    prefix: 'code_mail_templates',
    fixedLocale: 'en',
  })
  assert.match(mail, /data-validation-field="code_mail_templates\.en\.subject"[^>]*required/)
  assert.match(mail, /data-validation-field="code_mail_templates\.en\.body"/)
  assert.ok(mail.includes('{{brand}} {{code}} {{minutes}} {{purpose}}'))
})

test('the email editor enforces its HTML budget in UTF-8 bytes', () => {
  const editor = boundInstance(
    messagingWorkspace(),
    'MailTemplatesEditor',
    { modelValue: { en: { subject: 'Code', body: '', html: '' } }, locale: 'en' },
    { prefix: 'code_mail_templates' },
  )
  try {
    const upper = 2 * 1024 * 1024
    editor.bound.modelValue.en.html = '界'.repeat(Math.floor(upper / 3)) + 'xx'
    assert.equal(editor.state.htmlError.value, '')
    editor.bound.modelValue.en.html += 'x'
    assert.ok(editor.state.htmlError.value)
  } finally {
    editor.close()
  }
})

test('message routes offer the purposes of their owner and only enabled connectors', async () => {
  const connectors = [
    { id: 'mail', capability: 'email', enabled: true, name: 'Mail' },
    { id: 'retired', capability: 'email', enabled: false, name: 'Retired' },
    { id: 'text', capability: 'sms', enabled: true, name: 'Text' },
  ]
  const workspace = messagingWorkspace({
    /** 列出存储的连接器 */
    getAdminConnectors: () => ({
      items: connectors,
      drivers: [],
      capability_counts: {},
      page: 1,
      page_size: 25,
      total: connectors.length,
    }),
  })
  const routes = { email: { login: 'retired' }, sms: {} }
  const editor = boundInstance(workspace, 'MessageRoutesEditor', { modelValue: routes })

  try {
    const { state, bound } = editor
    /** 列出频道上提供的目的标识符 */
    const offered = (channel) => state.purposes(channel).map((purpose) => purpose.id)
    await state.load()
    assert.deepEqual(operations(workspace).slice(-1), ['getAdminConnectors'])
    assert.deepEqual(offered('email'), ['default', ...everyPurpose, 'invite'])
    assert.deepEqual(offered('sms'), ['default', ...everyPurpose])
    assert.deepEqual(
      state.choices('email').map((item) => item.id),
      ['mail'],
    )
    assert.ok(state.unavailable('email', 'login'))

    // 通过替换的路由对象分配一个启用的连接器
    state.assign('email', 'login', { target: { value: 'mail' } })
    await vue.nextTick()
    assert.equal(bound.modelValue.email.login, 'mail')
    assert.equal(routes.email.login, 'retired')
    assert.ok(!state.unavailable('email', 'login'))

    bound.application = true
    await vue.nextTick()
    const application = everyPurpose.filter((purpose) => purpose !== 'security')
    assert.deepEqual(offered('email'), ['default', ...application])
    assert.deepEqual(offered('sms'), ['default', ...application])
  } finally {
    editor.close()
  }
})

test('an assigned connector outside the option page keeps its name and can be selected from its own page', async () => {
  const connectors = Array.from({ length: 26 }, (_, index) => ({
    id: `sender-${index}`,
    capability: 'email',
    enabled: true,
    name: `Sender ${index}`,
  }))

  const workspace = messagingWorkspace({
    /** 读取连接器页面或明确选定的参考内容 */
    getAdminConnectors: ({ query }) => {
      const page = query.page || 1
      const page_size = query.page_size || 25
      const rows = query.ids
        ? connectors.filter((item) => query.ids.split(',').includes(item.id))
        : connectors
      const items = rows.slice((page - 1) * page_size, page * page_size)
      return { items, total: rows.length, page, page_size, drivers: [], capability_counts: {} }
    },
  })

  const editor = boundInstance(workspace, 'MessageRoutesEditor', {
    modelValue: { email: { login: 'sender-25' }, sms: {} },
  })
  try {
    const { state, bound } = editor
    await state.load()
    assert.equal(state.choices('email').length, 25)
    assert.equal(state.assignedLabel('email', 'login'), 'Sender 25')
    assert.deepEqual(workspace.calls.at(-1).query, { ids: 'sender-25', page_size: 100 })
    await state.catalogue.turn(1)
    assert.equal(state.choices('email')[0].id, 'sender-25')
    assert.equal(bound.modelValue.email.login, 'sender-25')
  } finally {
    editor.close()
  }
})

test('connectors and instance templates that could not be read are reported and read again', async () => {
  let failing = true
  /** 在测试数据恢复之前，服务不可用，导致测试失败 */
  const guarded = (result) => () => {
    if (failing) throw new Error('Unavailable')
    return result
  }
  const connectors = [{ id: 'mail', capability: 'email', enabled: true, name: 'Mail' }]

  const workspace = messagingWorkspace({
    getAdminConnectors: guarded({
      items: connectors,
      drivers: [],
      capability_counts: {},
      page: 1,
      page_size: 25,
      total: 1,
    }),
    getAdminSettings: guarded(storedSettings()),
  })
  const routes = boundInstance(workspace, 'MessageRoutesEditor', {
    modelValue: { email: { login: 'mail' }, sms: {} },
  })

  const messaging = {
    routes: { email: {}, sms: {} },
    code_mail_templates: null,
    sms_templates: null,
  }
  const editor = boundInstance(workspace, 'ApplicationMessagingEditor', { modelValue: messaging })

  try {
    // 在连接器未知的情况下，赋值不会被称为移除
    await Promise.all([routes.state.load(), editor.state.loadDefaults()])
    assert.equal(routes.state.catalogue.error.value, 'Unavailable')
    assert.equal(routes.state.catalogue.loaded.value, false)
    assert.equal(editor.state.instance.error.value, 'Unavailable')
    assert.equal(editor.state.defaults.value, null)
    assert.equal(routes.bound.modelValue.email.login, 'mail')

    failing = false
    await Promise.all([routes.state.catalogue.retry(), editor.state.instance.reload()])
    assert.equal(routes.state.catalogue.error.value, '')
    assert.ok(!routes.state.unavailable('email', 'login'))
    assert.equal(editor.state.defaults.value.revision, 4)
  } finally {
    routes.close()
    editor.close()
  }
})

test('an application starts its own templates from independent copies of the instance templates', async () => {
  const settings = storedSettings()
  const workspace = messagingWorkspace({
    /** 读取实例设置 */
    getAdminSettings: () => settings,
  })
  const messaging = {
    routes: { email: {}, sms: {} },
    code_mail_templates: null,
    sms_templates: null,
  }
  const editor = boundInstance(workspace, 'ApplicationMessagingEditor', { modelValue: messaging })

  try {
    const { state, bound } = editor
    await state.loadDefaults()
    assert.deepEqual(state.parameters.value, { mappings: {}, orders: {} })

    // 复制实例模板并构建其参数文本
    state.toggleSms({ target: { checked: true } })
    state.toggleMail({ target: { checked: true } })
    assert.deepEqual(bound.modelValue.sms_templates, settings.sms_templates)
    assert.equal(state.smsLocale.value, 'en')
    assert.equal(state.mailLocale.value, 'en')
    assert.equal(state.parameters.value.orders['en.login'], 'code')
    bound.modelValue.sms_templates.en.login.sign_name = 'Application'
    bound.modelValue.code_mail_templates.en.subject = 'Application code'
    assert.equal(settings.sms_templates.en.login.sign_name, 'Fixture')
    assert.equal(settings.code_mail_templates.en.subject, 'Code')

    // 以另一种语言显示被拒绝的字段，然后返回到实例模板
    bound.modelValue.sms_templates.fr = templates.emptySmsTemplates()
    state.reveal('messaging.sms_templates.fr.login.parameters')
    assert.equal(state.smsLocale.value, 'fr')
    state.toggleSms({ target: { checked: false } })
    assert.equal(bound.modelValue.sms_templates, null)
    assert.deepEqual(state.parameters.value, { mappings: {}, orders: {} })

    // 根据存储的参数显示另一个应用
    bound.modelValue = {
      routes: { email: {}, sms: {} },
      code_mail_templates: null,
      sms_templates: { ja: { login: storedTemplate({ parameter_order: ['code', 'ttl'] }) } },
    }
    await vue.nextTick()
    assert.equal(state.smsLocale.value, 'ja')
    assert.equal(state.parameters.value.orders['ja.login'], 'code, ttl')
  } finally {
    editor.close()
  }
})

test('the system page saves an emptied mapping as empty and refuses invalid mapping text', async () => {
  const saved = []
  const workspace = messagingWorkspace({
    /** 读取实例设置 */
    getAdminSettings: () => storedSettings(),
    /** 记录保存的设置和答案，以便进行下一次修订 */
    patchAdminSettings: ({ body }) => {
      saved.push(structuredClone(body))
      return { ...storedSettings(5), ...body, revision: 5 }
    },
  })
  const page = mountSetup(
    'apps/account/app/pages/admin/messaging.vue',
    workspace.globals,
    {},
    imports,
  )

  try {
    const state = page.state
    await state.load()
    state.smsMappings.value['en.login'] = ''
    state.smsOrders.value['en.login'] = 'code, ttl'
    await state.save()
    assert.equal(state.error.value, '')
    assert.deepEqual(saved[0].sms_templates.en.login.parameters, {})
    assert.deepEqual(saved[0].sms_templates.en.login.parameter_order, ['code', 'ttl'])
    assert.deepEqual(saved[0].sms_templates.en.reset.parameters, { code: '{{code}}' })
    assert.equal(saved[0].expected_revision, 4)

    // 拒绝没有映射关系的文本，不发送任何内容
    state.smsMappings.value['en.reset'] = '{broken'
    await state.save()
    assert.equal(saved.length, 1)
    assert.equal(state.error.value, '短信参数映射必须是 JSON 对象，名称和变量值均为字符串。')
    assert.equal(state.selectedTab.value, 'sms')
  } finally {
    page.close()
  }
})
