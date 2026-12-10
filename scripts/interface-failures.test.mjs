import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createRequire } from 'node:module'
import * as vue from 'vue'
import { loadSource } from './interaction-harness.mjs'

const require = createRequire(import.meta.url)
const ui = loadSource('layers/ui/app/composables/useInterfaceErrors.ts', {
  /** 提供共享故障的未翻译接口语言 */
  useLocale: () => ({
    /** 保留共享的失败翻译关键 */
    t: (value) => value,
  }),
})

test('interface failures retain stable identities and translate only at presentation', () => {
  let prefix = 'first:'
  const failures = loadSource('layers/ui/app/composables/useInterfaceErrors.ts', {
    /** 为接口语言提供一个可更改的前缀 */
    useLocale: () => ({
      /** 前缀每个翻译键以当前的标记 */
      t: (value) => prefix + value,
    }),
  })
  assert.equal(failures.ErrPasswordMismatch.message, 'password mismatch')
  assert.ok(Object.isFrozen(failures.ErrPasswordMismatch))
  assert.ok(failures.ErrPasswordMismatch instanceof failures.InterfaceError)
  assert.match(failures.interfaceErrorMessage(failures.ErrPasswordMismatch), /^first:/)
  prefix = 'second:'
  assert.match(failures.interfaceErrorMessage(failures.ErrPasswordMismatch), /^second:/)

  const cause = new Error('synthetic private detail')
  const failure = failures.ErrPasswordMismatch.withCause(cause).withField('password_confirmation')
  assert.equal(failure.cause, cause)
  assert.equal(failure.code, failures.ErrPasswordMismatch.code)
  assert.equal(failure.field, 'password_confirmation')
  assert.equal(failure.message, failures.ErrPasswordMismatch.message)
})

test('browser failure reporting records a shared uncaught error once without its private details', () => {
  const hooks = new Map()
  const messages = []
  const { reportInterfaceFailure } = loadSource('layers/ui/app/composables/useInterfaceErrors.ts', {
    console: {
      /** 收集浏览器错误输出 */
      error: (...message) => messages.push(message),
    },
  })
  const plugin = loadSource('layers/ui/app/plugins/interface-failures.client.ts', {
    /** 对钩子记录器执行插件操作 */
    defineNuxtPlugin: (setup) =>
      setup({
        /** 为每个事件保留已注册的处理器 */
        hook: (event, handler) => hooks.set(event, handler),
      }),
    reportInterfaceFailure,
  }).default

  assert.equal(plugin, undefined)
  const failure = new Error('synthetic private detail')
  hooks.get('vue:error')(failure)
  hooks.get('app:error')(failure)
  assert.deepEqual(messages, [['Browser interface failure', { boundary: 'uncaught' }]])
})

test('form errors render inline by default while success still uses a toast', async () => {
  const notices = []
  const component = loadSource(
    'layers/ui/app/components/FormFeedback.vue',
    {
      ...vue,
      /** 提供 toast 通知器 */
      useToasts: () => ({
        /** 记录每个显示的 toast */
        show: (...notice) => notices.push(notice),
      }),
    },
    undefined,
    true,
  ).default

  const { renderToString } = require('vue/server-renderer')
  const html = await renderToString(
    vue.createSSRApp(component, {
      error: 'Invalid form',
      success: 'Saved',
    }),
  )
  assert.match(html, /role="alert"/)
  assert.match(html, /Invalid form/)
  assert.doesNotMatch(html, /Saved/)
  assert.deepEqual(notices, [['success', 'Saved']])
})

test('interface failures stay separate from SDK failures and unexpected details remain private', () => {
  const sdk = require('@cerunite/sdk/api')
  const boundary = loadSource(
    'layers/ui/app/composables/useApi.ts',
    {
      ...ui,
      ...sdk,
      /** 提供边界的未翻译接口语言 */
      useLocale: () => ({
        /** 保留边界翻译关键词 */
        t: (value) => value,
      }),
    },
    ['apiErrorMessage'],
  )

  assert.equal(boundary.apiErrorMessage(ui.ErrPasswordMismatch), '两次输入的密码不一致。')
  assert.equal(
    boundary.apiErrorMessage(new Error('synthetic private detail')),
    '操作失败，请重试。',
  )
  assert.equal(
    boundary.apiErrorMessage(
      new sdk.ApiError(sdk.ErrApiInput, { publicMessage: 'Public protocol failure' }),
    ),
    'Public protocol failure',
  )
  assert.equal(ui.ErrPasswordMismatch instanceof sdk.ApiError, false)
})
