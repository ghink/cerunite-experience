import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import { loadSource } from './interaction-harness.mjs'
const failures = loadSource('layers/ui/app/composables/useInterfaceErrors.ts', {
  /** 提供未翻译的验证失败文本 */
  useLocale: () => ({
    /** 返回给定的消息 */
    t: (value) => value,
  }),
})
const require = createRequire(import.meta.url),
  ts = require('typescript')
const source = readFileSync(
  new URL('../layers/ui/app/components/CaptchaCheck.vue', import.meta.url),
  'utf8',
).match(/<script setup lang="ts">([\s\S]*?)<\/script>/)[1]
const code = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText
/** 针对提供的提供方编译验证组件 */
function harness(provider, api) {
  let exposed, unmount
  const refs = []
  const window = api
  new Function(
    'exports',
    'useLocale',
    'useTheme',
    'apiErrorMessage',
    'defineProps',
    'ref',
    'onBeforeUnmount',
    'defineExpose',
    'window',
    'document',

    ...Object.keys(failures),
    code,
  )(
    {},
    () => ({
      /** 保留验证消息的原文，不进行简体中文翻译 */
      t: (value) => value,
      locale: { value: 'en' },
    }),
    () => ({ resolved: { value: 'light' } }),
    (error) => error.message,
    () => ({ config: { provider, public_key: 'public-id' } }),
    (v) => {
      const r = { value: v }

      refs.push(r)
      return r
    },
    (fn) => (unmount = fn),
    (v) => (exposed = v),
    window,
    {},
    ...Object.values(failures),
  )
  refs[0].value = {}
  return {
    verify: exposed.verify,
    /** 像用户离开表单一样处理测试数据 */
    unmount: () => unmount(),
    /** 读取显示的验证失败信息 */
    failure: () => refs[1].value,
  }
}
test('Turnstile passes action and public key, consumes callback and removes widget on unmount', async () => {
  let options,
    removed = 0
  const h = harness('turnstile', {
    turnstile: {
      /** 捕获旋转门组件配置 */
      render(el, o) {
        options = o
        return 'widget'
      },
      /** 通过回调函数完成 Turnstile 挑战 */
      execute() {
        options.callback('verified-token')
      },
      /** 统计转门移除次数 */
      remove() {
        removed++
      },
    },
  })

  assert.deepEqual(await h.verify('send_code'), { provider: 'turnstile', token: 'verified-token' })
  assert.equal(options.action, 'send_code')
  assert.equal(options.sitekey, 'public-id')
  assert.equal(options.language, 'en')
  assert.equal(options.theme, 'light')
  h.unmount()
  assert.equal(removed, 1)
})
test('GeeTest bind flow returns only the four proof fields and destroys the instance', async () => {
  let opts,
    ready,
    success,
    destroyed = 0
  const obj = {
    /** 安排 GeeTest 准备回调 */
    onReady(fn) {
      ready = fn
      queueMicrotask(fn)
      return obj
    },
    /** 存储 GeeTest 完成回调 */
    onSuccess(fn) {
      success = fn

      return obj
    },
    /** 保持验证实例可供链式设置使用 */
    onError() {
      return obj
    },
    /** 在解除设置后返回验证实例 */
    onClose() {
      return obj
    },
    /** 在验证提示出现时完成质询 */
    showCaptcha() {
      success()
    },

    /** 返回包含额外不受信任字段的提供方凭证 */
    getValidate() {
      return {
        lot_number: 'lot',
        captcha_output: 'out',
        pass_token: 'pass',
        gen_time: '123',
        captcha_id: 'untrusted-extra',
      }
    },
    /** 统计已发布的 GeeTest 验证实例数量 */
    destroy() {
      destroyed++
    },
  }

  const h = harness('geetest', {
    /** 记录设置并返回一个可用的 GeeTest 实例 */
    initGeetest4(o, cb) {
      opts = o
      cb(obj)
    },
  })
  assert.deepEqual(await h.verify('login'), {
    provider: 'geetest',
    lot_number: 'lot',
    captcha_output: 'out',
    pass_token: 'pass',
    gen_time: '123',
  })
  assert.equal(opts.product, 'bind')
  assert.equal(opts.protocol, 'https://')
  assert.equal(opts.language, 'eng')
  assert.equal(opts.captchaId, 'public-id')
  h.unmount()
  assert.equal(destroyed, 1)
})
test('GeeTest provider error rejects business operation; cancelled late initialisation is destroyed', async () => {
  let callback
  const h = harness('geetest', {
    /** 在提供方报告错误时，延迟初始化 */
    initGeetest4(o, cb) {
      callback = cb
      queueMicrotask(() => o.onError())
    },
  })
  await assert.rejects(h.verify('login'))
  assert.ok(h.failure())
  h.unmount()
  let destroyed = 0
  callback({
    /** 统计已发布的 GeeTest 验证实例数量 */
    destroy() {
      destroyed++
    },
  })
  assert.equal(destroyed, 1)
})
