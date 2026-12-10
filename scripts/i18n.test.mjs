import assert from 'node:assert/strict'
import { readFileSync, readdirSync, realpathSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'

const root = fileURLToPath(new URL('../', import.meta.url))
const require = createRequire(path.join(root, 'package.json'))
const vueRequire = createRequire(realpathSync(path.join(root, 'node_modules/vue/package.json')))
const { parse } = vueRequire('@vue/compiler-sfc')
const { baseParse } = vueRequire('@vue/compiler-dom')
const ts = require('typescript')
const runtime = path.join(root, 'layers/ui/app/i18n/runtime.ts')
const compiled = ts.transpileModule(readFileSync(runtime, 'utf8'), {
  compilerOptions: {
    esModuleInterop: true,
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
  },
}).outputText
const exports = {}
new Function('require', 'exports', compiled)(createRequire(runtime), exports)
const { translate, normaliseLocale, preferredLocale, interfaceLanguages } = exports
const en = require('./layers/ui/app/i18n/en.json')
const chinese = require('./layers/ui/app/i18n/zh-CN.json')

/** 递归地列出目录下的所有文件 */
function files(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((f) =>
    f.isDirectory() ? files(path.join(dir, f.name)) : [path.join(dir, f.name)],
  )
}

test('locale families, fallback and parameter substitution preserve user values', () => {
  assert.deepEqual(
    interfaceLanguages.map(({ value }) => value),
    ['zh-CN', 'en'],
  )
  for (const { value, label } of interfaceLanguages) {
    assert.ok(label.trim())
    assert.equal(normaliseLocale(value.toUpperCase()), value)
  }
  assert.equal(normaliseLocale('en-GB'), 'en')
  assert.equal(normaliseLocale('zh-Hans-CN'), 'zh-CN')
  assert.equal(normaliseLocale('fr'), null)
  assert.equal(preferredLocale('fr-FR en-US zh-CN'), 'en')
  assert.equal(preferredLocale('fr de'), null)
  assert.equal(preferredLocale('x'.repeat(513)), null)
  assert.equal(
    translate('en', 'ui.hello_0', { 0: '用户 {1} <script>' }),
    'Hello, 用户 {1} <script>',
  )
  assert.equal(translate('zh-CN', 'ui.hello_0', { 0: '用户' }), '你好，用户')
  assert.equal(translate('en', 'ui.hello_0'), 'Hello, {0}')
})

test('the catalogues share stable identifiers and have matching non-empty translations', () => {
  /** 收集并整理翻译中的占位符位置 */
  const placeholders = (text) => [...text.matchAll(/\{(\d+)\}/g)].map((v) => v[1]).sort()
  assert.deepEqual(Object.keys(en).sort(), Object.keys(chinese).sort())
  for (const [key, english] of Object.entries(en)) {
    assert.match(key, /^ui\.[a-z0-9_]+$/)
    assert.ok(english.trim() && chinese[key].trim(), `Empty translation: ${key}`)
    assert.ok(!/\p{Script=Han}/u.test(english), `Chinese in English translation: ${key}`)
    assert.doesNotMatch(
      english,
      /\b(?:mini program|authorization)\b/i,
      `Interface terminology: ${key}`,
    )
    assert.deepEqual(placeholders(english), placeholders(chinese[key]), `Parameters differ: ${key}`)
  }
})

/** 列出接口源代码中所有的脚本：模块、组件脚本和模板表达式 */
function interfaceScripts() {
  const scripts = []
  const sources = [
    ...files(path.join(root, 'apps/account/app')),
    ...files(path.join(root, 'layers/ui/app')),
  ]
  for (const file of sources) {
    if (file.endsWith('.ts')) scripts.push({ file, source: readFileSync(file, 'utf8') })
    if (!file.endsWith('.vue')) continue
    const { descriptor } = parse(readFileSync(file, 'utf8'))
    if (descriptor.scriptSetup) scripts.push({ file, source: descriptor.scriptSetup.content })
    if (descriptor.template) scripts.push(...templateScripts(file, descriptor.template.content))
  }
  return scripts
}

/** 列出模板表达式，并检查表达式之外的文本和属性是否含有未翻译的中文 */
function templateScripts(file, template) {
  const scripts = []
  /** 访问一个模板节点及其子节点 */
  function walk(node) {
    if (node.type === 2)
      assert.ok(
        !/\p{Script=Han}/u.test(node.content) || allowed.has(node.content.trim()),
        `Untranslated template text in ${file}: ${node.content}`,
      )
    if (node.type === 5) scripts.push({ file, source: node.content.content })
    for (const prop of node.props || []) {
      if (prop.type === 6 && prop.value)
        assert.ok(!/\p{Script=Han}/u.test(prop.value.content), `Untranslated attribute in ${file}`)
      if (prop.type === 7 && prop.exp) scripts.push({ file, source: prop.exp.content })
    }
    for (const child of node.children || []) walk(child)
  }
  walk(baseParse(template))
  return scripts
}

/** 检查脚本中每个字符串字面量，判断其是否为翻译调用的文本 */
function literals(source, visit) {
  const ast = ts.createSourceFile('ui.ts', source, ts.ScriptTarget.Latest, true)
  /** 访问一个语法节点及其子节点 */
  function walk(node) {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      const call = node.parent
      const translated =
        ts.isCallExpression(call) &&
        call.expression.getText(ast) === 't' &&
        call.arguments[0] === node
      visit(node.text, translated)
    }
    ts.forEachChild(node, walk)
  }
  walk(ast)
}

const allowed = new Set(['Cerunite 壹枢', '壹枢', '简体中文'])

test('every translation call uses a known key and interface text lives in a catalogue', () => {
  for (const { file, source } of interfaceScripts())
    literals(source, (text, translated) => {
      if (translated) assert.ok(Object.hasOwn(en, text), `Missing translation in ${file}: ${text}`)
      else
        assert.ok(
          !/\p{Script=Han}/u.test(text) || allowed.has(text),
          `Untranslated literal in ${file}: ${text}`,
        )
    })
})

test('every translation belongs to a string the interface still uses', () => {
  const used = new Set()
  for (const { source } of interfaceScripts())
    literals(source, (text, translated) => {
      if (translated) used.add(text)
    })
  const unused = Object.keys(en).filter((key) => !used.has(key))
  assert.deepEqual(unused, [])
})

test('translated menus and scoped labels update in one render without replacing drafts', async () => {
  const { computed, ref, watchEffect, nextTick } = require('vue')
  const file = path.join(root, 'layers/ui/app/composables/useTranslated.ts')
  const compiled = ts.transpileModule(readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText
  const api = {}
  new Function('exports', 'computed', compiled)(api, computed)
  const locale = ref('zh-CN'),
    draft = ref('未保存の名前')
  /** 返回翻译后的接口文本 */
  const t = (source) => translate(locale.value, source)

  const menu = api.useTranslated(() => [{ label: t('ui.applications') }])
  const labels = api.useTranslated(() => ({ title: t('ui.branding') }))
  const renders = []
  const stop = watchEffect(() => renders.push([menu.map((item) => item.label), labels.title]))
  locale.value = 'en'
  await nextTick()
  assert.deepEqual(renders, [
    [['应用管理'], '品牌化'],
    [['Applications'], 'Branding'],
  ])
  assert.equal(draft.value, '未保存の名前')
  stop()
})

test('content language matching is independent from system UI and preserves scripts', () => {
  const file = path.join(root, 'layers/ui/app/composables/useContentText.ts')
  const compiled = ts.transpileModule(readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText
  const { ref } = require('vue')
  const locale = ref('zh-CN'),
    explicitLocale = ref(null),
    storage = new Map()
  const route = { query: { ui_locales: 'fr-CA' } }
  const api = {}

  new Function('exports', 'useLocale', 'useRoute', 'localStorage', 'navigator', compiled)(
    api,
    () => ({ locale, explicitLocale }),
    () => route,
    {
      /** 读取该浏览器的存储偏好设置 */
      getItem: (key) => storage.get(key),
    },
    { languages: ['zh-CN'] },
  )
  const { text } = api.useContentText()
  assert.equal(text('Default', { fr: 'Mon application', en: 'My application' }), 'Mon application')
  explicitLocale.value = 'en'
  locale.value = 'en'
  assert.equal(text('Default', { fr: 'Mon application', en: 'My application' }), 'My application')
  explicitLocale.value = null
  route.query.ui_locales = 'zh-Hant'
  assert.equal(text('Default', { 'zh-Hans': '简体', 'zh-Hant': '繁體' }), '繁體')
  assert.equal(text('<app>{{code}}', { ja: 'アプリ' }), '<app>{{code}}')
})
