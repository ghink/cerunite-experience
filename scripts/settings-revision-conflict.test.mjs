import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as vue from 'vue'
import { loadSource, mountSetup } from './interaction-harness.mjs'
import { accountWorkspace, fixtureAccount, rejection } from './account-fixtures.mjs'

const merging = loadSource('layers/ui/app/utils/draftRebase.ts')
const keys = loadSource('apps/account/app/utils/messageSettings.ts')

/** 描述存储的实例设置，包含特定的差异 */
function storedSettings(changes = {}) {
  return {
    revision: 1,
    brand_name: 'Fixture',
    brand_name_i18n: {},
    brand_tagline_i18n: {},
    registration: true,
    block_words: ['reserved'],
    allowed_email_domains: [],
    blocked_email_domains: [],
    message_routes: { email: {}, sms: {} },
    message_priority: { email: [], sms: [] },
    code_mail_templates: { 'zh-CN': { subject: 'Code', body: 'Body' } },
    sms_templates: {},
    default_locale: 'zh-CN',
    security_notifications: true,
    security_notifications_sms: false,
    ...changes,
  }
}

/** 提供一个设置存储，拒绝针对过时版本的保存 */
function settingsServer() {
  const server = { settings: storedSettings(), saves: [] }
  const handlers = {
    /** 返回存储的设置 */
    getAdminSettings: () => structuredClone(server.settings),
    /** 保存当前版本的保存文件 */
    patchAdminSettings: ({ body }) => {
      server.saves.push(body)
      if (body.expected_revision !== server.settings.revision)
        throw rejection(409, {
          errorKey: 'settings_changed',
          publicMessage: 'Settings have changed',
        })
      const { expected_revision: _expected, ...fields } = body
      server.settings = { ...server.settings, ...fields, revision: server.settings.revision + 1 }
      return structuredClone(server.settings)
    },
  }
  return { server, handlers }
}

/** 将某个设置页面映射到脚本化的设置存储中 */
function settingsPage(page, handlers) {
  const user = fixtureAccount({ admin: true })
  const workspace = accountWorkspace({
    user,
    handlers,
    path: `/admin/${page}`,
    middleware: 'admin',
  })

  // 添加页面辅助工具，共享工作区不会加载
  const globals = {
    ...workspace.globals,
    ...loadSource('layers/ui/app/composables/useFormDraft.ts', vue),
    /** 立即评估翻译后的值 */
    useTranslated: (factory) => factory(),
    /** 供应惰性品牌应用 */
    useBranding: () => ({
      /** 忽略应用的品牌标识 */
      apply: () => {},
    }),
  }

  const component = mountSetup(
    `apps/account/app/pages/admin/${page}.vue`,
    globals,
    {},
    {
      '~/utils/messageSettings': keys,
    },
  )
  return { ...component, workspace }
}

test('a rebased draft keeps its own changes and takes every other field from the latest values', () => {
  const baseline = { name: 'Old', limit: 5, words: ['a'] }
  const draft = { name: 'Mine', limit: 5, words: ['a'] }
  const latest = { name: 'Old', limit: 9, words: ['a', 'b'], revision: 4 }

  const result = merging.rebaseDraft(baseline, draft, latest)
  assert.deepEqual(result.merged, { name: 'Mine', limit: 9, words: ['a', 'b'], revision: 4 })
  assert.deepEqual(result.kept, ['name'])
  assert.deepEqual(result.contested, [])
})

test('nested settings merge independent languages and routes and name only conflicting fields', () => {
  const base = {
    brand_name_i18n: { en: 'Old', fr: 'Indigo' },
    message_routes: { email: { login: 'a', reset: 'b' } },
  }
  const draft = {
    brand_name_i18n: { ...base.brand_name_i18n, en: 'Mine' },
    message_routes: { email: { login: 'c', reset: 'b' } },
  }
  const saved = {
    brand_name_i18n: { en: 'Old', fr: 'Cobalt' },
    message_routes: { email: { login: 'd', reset: 'e' } },
  }
  const result = merging.rebaseDraft(base, draft, saved, { nested: true })
  assert.deepEqual(result.merged, {
    brand_name_i18n: { en: 'Mine', fr: 'Cobalt' },
    message_routes: { email: { login: 'c', reset: 'e' } },
  })
  assert.deepEqual(result.contested, ['message_routes.email.login'])

  const deleted = merging.rebaseDraft(base, { ...base, brand_name_i18n: { en: 'Old' } }, saved, {
    nested: true,
  })
  assert.deepEqual(deleted.merged.brand_name_i18n, { en: 'Old' })
  assert.deepEqual(deleted.contested, ['brand_name_i18n.fr'])
})

test('a field changed on both sides keeps the draft value and is reported as contested', () => {
  const result = merging.rebaseDraft(
    { name: 'Old', limit: 5 },
    { name: 'Mine', limit: 7 },
    { name: 'Theirs', limit: 7, revision: 2 },
  )
  assert.deepEqual(result.merged, { name: 'Mine', limit: 7, revision: 2 })
  assert.deepEqual(result.kept, ['name', 'limit'])
  assert.deepEqual(result.contested, ['name'])
})

test('JSON drafts distinguish a stored null from a missing object and merge arrays as whole values', () => {
  const baseline = { note: null, tags: ['a'], obsolete: 1 }
  const edited = { note: { mine: 1 }, added: { mine: 1 }, tags: ['a', 'b'] }
  const latest = { note: { theirs: 2 }, added: { theirs: 2 }, tags: ['c'], obsolete: 2 }
  const result = merging.rebaseDraft(baseline, edited, latest, { nested: true, preserveNull: true })
  assert.deepEqual(result.merged, {
    note: { mine: 1 },
    added: { mine: 1, theirs: 2 },
    tags: ['a', 'b'],
  })
  assert.deepEqual(result.contested.sort(), ['note', 'obsolete', 'tags'])
})

test('identity settings rejected for an outdated revision are saved after loading the latest settings', async () => {
  const { server, handlers } = settingsServer()
  const page = settingsPage('settings', handlers)

  try {
    await page.state.load()
    page.state.settings.value.brand_name = 'Renamed'
    page.state.words.value = 'reserved\nadded'

    // 在提交此草稿之前，另一位管理员会保存消息设置
    server.settings = { ...server.settings, default_locale: 'en', revision: 2 }
    await page.state.save()
    assert.equal(page.state.outdated.value, true)
    assert.equal(page.state.error.value, 'Settings have changed')
    assert.equal(page.state.settings.value.brand_name, 'Renamed')

    await page.state.rebase()
    assert.equal(page.state.outdated.value, false)
    assert.equal(page.state.success.value, '已载入最新设置并保留你的修改，请检查后再次保存。')
    assert.equal(page.state.settings.value.brand_name, 'Renamed')
    assert.equal(page.state.words.value, 'reserved\nadded')
    assert.equal(page.state.formDraft.dirty.value, true)

    await page.state.save()
    assert.equal(page.state.error.value, '')
    assert.equal(server.saves.at(-1).expected_revision, 2)
    assert.deepEqual(server.settings.block_words, ['reserved', 'added'])
    assert.equal(server.settings.brand_name, 'Renamed')
    assert.equal(server.settings.default_locale, 'en')
    assert.equal(page.state.formDraft.dirty.value, false)
  } finally {
    page.close()
  }
})

test('a setting that both administrators changed keeps the draft and is counted in the confirmation', async () => {
  const { server, handlers } = settingsServer()
  const page = settingsPage('settings', handlers)

  try {
    await page.state.load()
    page.state.settings.value.brand_name = 'Mine'
    server.settings = {
      ...server.settings,
      brand_name: 'Theirs',
      registration: false,
      revision: 2,
    }
    await page.state.save()
    await page.state.rebase()

    assert.equal(page.state.settings.value.brand_name, 'Mine')
    assert.equal(page.state.settings.value.registration, false)
    assert.match(page.state.success.value, /其中 1 项也被其他管理员修改.*brand_name/)
  } finally {
    page.close()
  }
})

test('settings edited during a conflict reload remain in the rebased draft', async () => {
  const { server, handlers } = settingsServer()
  const response = Promise.withResolvers()
  const reading = Promise.withResolvers()
  let hold = false
  const page = settingsPage('settings', {
    ...handlers,
    /** 在输入其他本地编辑内容之前，保持当前的冲突读取状态 */
    getAdminSettings: () => {
      if (!hold) return handlers.getAdminSettings()
      reading.resolve()
      return response.promise
    },
  })
  try {
    await page.state.load()
    page.state.settings.value.brand_name = 'First draft'
    server.settings.revision++
    await page.state.save()

    // 在最新设置生效之前，请输入更多文本
    hold = true
    const rebasing = page.state.rebase()
    await reading.promise
    page.state.settings.value.brand_name = 'Later edit'
    response.resolve(handlers.getAdminSettings())
    await rebasing
    assert.equal(page.state.settings.value.brand_name, 'Later edit')
    assert.equal(page.state.formDraft.dirty.value, true)
  } finally {
    page.close()
  }
})

test('an ordinary reload preserves text entered after the request started', async () => {
  const { server, handlers } = settingsServer()
  const pending = Promise.withResolvers()
  const reading = Promise.withResolvers()
  const page = settingsPage('settings', handlers)
  try {
    await page.state.load()
    page.workspace.handlers.getAdminSettings = () => {
      reading.resolve()
      return pending.promise
    }
    const reload = page.state.reload()
    await reading.promise
    page.state.settings.value.brand_name = 'Later edit'
    pending.resolve({
      ...server.settings,
      revision: 2,
      block_words: ['remote'],
      registration: false,
    })
    await reload

    assert.equal(page.state.settings.value.brand_name, 'Later edit')
    assert.equal(page.state.words.value, 'remote')
    assert.equal(page.state.settings.value.registration, false)
    assert.equal(page.state.revision.value, 2)
    assert.equal(page.state.formDraft.dirty.value, true)
  } finally {
    page.close()
  }
})

test('a messaging reload retains unfinished parameters and their selected language', async () => {
  const { server, handlers } = settingsServer()
  const template = { template_id: 'old', sign_name: '', parameters: {}, parameter_order: [] }
  server.settings.sms_templates = { en: { login: template }, fr: { login: template } }
  const page = settingsPage('messaging', handlers)
  const pending = Promise.withResolvers()
  const reading = Promise.withResolvers()
  try {
    await page.state.load()
    page.state.smsLocale.value = 'en'
    page.workspace.handlers.getAdminSettings = () => {
      reading.resolve()
      return pending.promise
    }

    // 在服务器移除语言之前编辑参数
    const reload = page.state.reload()
    await reading.promise
    page.state.smsMappings.value['en.login'] = '{"code":'
    pending.resolve({
      ...server.settings,
      revision: 2,
      default_locale: 'fr',
      sms_templates: { fr: { login: { ...template, template_id: 'new' } } },
    })
    await reload

    assert.equal(page.state.settings.value.default_locale, 'fr')
    assert.equal(page.state.settings.value.sms_templates.fr.login.template_id, 'new')
    assert.equal(page.state.settings.value.sms_templates.en.login.template_id, 'old')
    assert.equal(page.state.smsMappings.value['en.login'], '{"code":')
    assert.equal(page.state.smsLocale.value, 'en')
    assert.equal(page.state.formDraft.dirty.value, true)
  } finally {
    page.close()
  }
})

test('message settings rejected for an outdated revision keep their draft through the reload', async () => {
  const { server, handlers } = settingsServer()
  const page = settingsPage('messaging', handlers)

  try {
    await page.state.load()
    page.state.settings.value.security_notifications = false

    // 在草稿提交之前，另一位管理员会保存身份设置
    server.settings = { ...server.settings, brand_name: 'Renamed', revision: 2 }
    await page.state.save()
    assert.equal(page.state.outdated.value, true)

    await page.state.rebase()
    assert.equal(page.state.outdated.value, false)
    assert.equal(page.state.settings.value.security_notifications, false)
    await page.state.save()
    assert.equal(server.settings.security_notifications, false)
    assert.equal(server.settings.brand_name, 'Renamed')
  } finally {
    page.close()
  }
})

test('discarding the draft clears the notice and another failure does not raise it', async () => {
  const { server, handlers } = settingsServer()
  const page = settingsPage('settings', handlers)

  try {
    await page.state.load()
    page.state.settings.value.brand_name = 'Renamed'
    server.settings = { ...server.settings, revision: 2 }
    await page.state.save()
    assert.equal(page.state.outdated.value, true)

    await page.state.load()
    assert.equal(page.state.outdated.value, false)
    assert.equal(page.state.settings.value.brand_name, 'Fixture')

    // 因其他原因被拒绝仍属于普通错误
    page.workspace.handlers.patchAdminSettings = () => {
      throw rejection(400, { publicMessage: 'Invalid value' })
    }
    page.state.settings.value.brand_name = 'Other'
    await page.state.save()
    assert.equal(page.state.outdated.value, false)
    assert.equal(page.state.error.value, 'Invalid value')
  } finally {
    page.close()
  }
})
