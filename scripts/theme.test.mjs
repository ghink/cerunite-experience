import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'

const require = createRequire(import.meta.url)
const ts = require('typescript')
const exports = {}
new Function(
  'exports',
  'require',
  ts.transpileModule(
    readFileSync(new URL('../layers/ui/app/composables/useTheme.ts', import.meta.url), 'utf8'),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
  ).outputText,
)(exports, require)
const initialScript = readFileSync(
  new URL('../apps/account/public/theme-init.js', import.meta.url),
  'utf8',
)

/** 为孤立的浏览器提供存储和外观事件 */
function fixture(stored = null, dark = false, blocked = false) {
  const systemListeners = new Set(),
    storageListeners = new Set()
  const document = { documentElement: { dataset: {}, style: {} } }
  const localStorage = {
    /** 读取存储的主题或模拟阻塞存储 */
    getItem: () => {
      if (blocked) throw Error('blocked')
      return stored
    },
    /** 如果浏览器存储未被阻止，则写入主题 */
    setItem: (key, value) => {
      if (blocked) throw Error('blocked')

      stored = value
    },
  }
  const media = {
    matches: dark,
    /** 注册系统外观监听器 */
    addEventListener: (_, listener) => systemListeners.add(listener),
    /** 移除系统外观监听器 */
    removeEventListener: (_, listener) => systemListeners.delete(listener),
  }

  const browser = {
    document,
    localStorage,
    /** 报告测试数据系统的外观 */
    matchMedia: () => media,
    /** 注册一个偏好监听器以接收存储变化的通知 */
    addEventListener: (_, listener) => storageListeners.add(listener),
    /** 移除偏好设置监听器 */
    removeEventListener: (_, listener) => storageListeners.delete(listener),
  }

  return {
    browser,
    root: document.documentElement,
    /** 返回保存的主题偏好设置 */
    stored: () => stored,
    /** 广播新的系统外观 */
    changeSystem(dark) {
      media.matches = dark
      for (const listener of systemListeners) listener()
    },
    /** 检查其他标签页中更改的主题偏好设置 */
    changeStorage(newValue, key = 'cerunite.theme', storageArea = localStorage) {
      stored = newValue
      for (const listener of storageListeners) listener({ key, newValue, storageArea })
    },
    /** 统计所有已注册的外观监听器 */
    listeners: () => systemListeners.size + storageListeners.size,
  }
}

test('first-paint script and SPA agree on saved, system, invalid and unavailable storage preferences', () => {
  const storageCases = [
    { stored: null },
    { stored: 'system' },
    { stored: 'light' },
    { stored: 'dark' },
    { stored: 'invalid' },
    { stored: 'dark', blocked: true },
  ]
  for (const { stored, blocked } of storageCases) {
    for (const dark of [true, false]) {
      const h = fixture(stored, dark, blocked)
      runInNewContext(initialScript, h.browser)
      const initial = { ...h.root.dataset }
      const theme = exports.createThemeController(h.browser)

      assert.deepEqual(h.root.dataset, initial)
      assert.equal(
        theme.preference.value,
        !blocked && ['light', 'dark'].includes(stored) ? stored : 'system',
      )
      assert.equal(
        theme.resolved.value,
        theme.preference.value === 'system' ? (dark ? 'dark' : 'light') : stored,
      )
      assert.equal(h.root.style.colorScheme, theme.resolved.value)
      theme.dispose()
    }
  }
})
test('explicit choice persists, ignores system changes and switches back to live system mode', () => {
  const h = fixture(null, true),
    theme = exports.createThemeController(h.browser)
  assert.equal(theme.resolved.value, 'dark')
  theme.setPreference('light')
  assert.equal(h.stored(), 'light')
  h.changeSystem(false)
  h.changeSystem(true)
  assert.equal(theme.resolved.value, 'light')
  theme.setPreference('system')
  assert.equal(theme.resolved.value, 'dark')
  h.changeSystem(false)
  assert.equal(theme.resolved.value, 'light')
  theme.dispose()
  assert.equal(h.listeners(), 0)
})
test('appearance synchronises across tabs and clearing preferences resumes system mode', () => {
  const h = fixture('light', true),
    theme = exports.createThemeController(h.browser)
  h.changeStorage('dark')
  assert.equal(theme.preference.value, 'dark')
  assert.equal(h.root.dataset.theme, 'cerunite-dark')
  h.changeStorage('light', 'cerunite.locale')
  assert.equal(theme.preference.value, 'dark')
  h.changeStorage('light', 'cerunite.theme', {})
  assert.equal(theme.preference.value, 'dark')
  h.changeStorage(null, null)
  assert.equal(theme.preference.value, 'system')
  assert.equal(theme.resolved.value, 'dark')
  theme.dispose()
})
test('blocked storage still allows immediate switching', () => {
  const h = fixture(null, false, true),
    theme = exports.createThemeController(h.browser)
  theme.setPreference('dark')
  assert.equal(h.root.dataset.theme, 'cerunite-dark')
  theme.setPreference('invalid')
  assert.equal(theme.resolved.value, 'light')
  theme.dispose()
})

/** 计算 RGB 十六进制颜色的相对亮度 */
function luminance(hex) {
  const rgb = hex
    .match(/\w\w/g)
    .map((part) => parseInt(part, 16) / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  return rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722
}
test('both themes keep body, muted, action and feedback text readable', () => {
  const css = readFileSync(new URL('../layers/ui/app/assets/main.css', import.meta.url), 'utf8')
  for (const mode of ['cerunite', 'cerunite-dark']) {
    const palette = css.match(new RegExp(`name: '${mode}';([\\s\\S]*?)\\n}`))[1]
    const surfaces =
      mode === 'cerunite'
        ? css.match(/:root \{([\s\S]*?)\n}/)[1]
        : css.match(/\[data-theme='cerunite-dark'\] \{([\s\S]*?)\n}/)[1]
    const colours = Object.fromEntries(
      [...`${palette}\n${surfaces}`.matchAll(/(--[\w-]+): #([a-f\d]{6});/g)].map((m) => [
        m[1],
        m[2],
      ]),
    )

    for (const [fg, bg] of [
      ['--color-base-content', '--color-base-100'],
      ['--ui-muted', '--color-base-100'],
      ['--ui-muted', '--color-base-200'],
      ['--color-primary', '--color-base-100'],
      ['--color-primary-content', '--color-primary'],
      ...['error', 'success', 'warning'].map((kind) => [`--color-${kind}`, `--ui-${kind}-soft`]),
    ]) {
      const a = luminance(colours[fg]),
        b = luminance(colours[bg])
      const contrast = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
      assert(contrast >= 4.5, `${mode}: ${fg} on ${bg} has contrast ${contrast.toFixed(2)}`)
    }
  }
})
