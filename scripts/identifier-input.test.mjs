// cspell:ignore inputmode
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import * as vue from 'vue'
import { loadSource, mountInstance } from './interaction-harness.mjs'
import { renderMarkup, useLocale } from './shell-fixtures.mjs'

const require = createRequire(import.meta.url)
const component = 'layers/ui/app/components/IdentifierInput.vue'
const codes = require('../layers/ui/app/utils/calling-codes.json')
const phone = loadSource('layers/ui/app/utils/phone.ts', {}, undefined, false, {
  './calling-codes.json': { default: codes },
})
const imports = { '../utils/phone': phone }

/** 提供一个封闭的调用码选择器，用于统计 dismissal 次数 */
function useSelectorFocus() {
  const dismissals = vue.ref(0)
  /** 记录一次解雇 */
  function close() {
    dismissals.value++
  }
  /** 保持选择器关闭 */
  async function toggle() {}
  return { open: vue.ref(false), root: vue.ref(), trigger: vue.ref(), close, toggle, dismissals }
}

/** 设置标识符字段，并收集其发布的每个值 */
function identifierField(modelValue = '', browser = {}) {
  const published = []
  const field = mountInstance(
    component,
    { useLocale, useSelectorFocus, navigator: { languages: ['zh-CN'] }, ...browser },
    { modelValue, label: 'Identifier' },
    imports,
    {
      /** 记录已发布的标识符 */
      'update:modelValue': (value) => published.push(value),
    },
  )

  /** 逐字输入文本，并返回输入过程中是否显示过手机号输入界面 */
  function type(text) {
    let presented = false
    for (let length = 1; length <= text.length; length++) {
      field.state.input({ target: { value: text.slice(0, length) } })
      presented ||= field.state.isPhone.value
    }
    return presented
  }
  return { ...field, published, type }
}

test('the calling region follows the browser language and honours an explicit choice on return', () => {
  const stored = new Map()
  const browser = {
    navigator: { languages: ['invalid!', 'en-GB'] },
    window: {
      localStorage: {
        /** 读取保存的调用区域 */
        getItem: (key) => stored.get(key),
        /** 保存选定的调用区域 */
        setItem: (key, value) => stored.set(key, value),
      },
    },
    /** 进入页面后解决调用区域问题 */
    onMounted: (callback) => callback(),
  }
  const first = identifierField('', browser)
  try {
    first.type('2079460958')

    assert.equal(first.published.at(-1), '+442079460958')
    first.state.choose('CN')
  } finally {
    first.close()
  }
  const second = identifierField('', browser)
  try {
    second.type('13800138000')
    assert.equal(second.published.at(-1), '+8613800138000')
  } finally {
    second.close()
  }
})

test('an email address that starts with digits is never presented as a phone number', () => {
  for (const address of ['12345678@qq.com', '1234567890@qq.com', '10086@example.test']) {
    const field = identifierField()
    try {
      assert.equal(field.type(address), false)
      field.state.settle()
      assert.equal(field.state.isPhone.value, false)
      assert.equal(field.published.at(-1), address)
      assert.equal(field.state.raw.value, address)
    } finally {
      field.close()
    }
  }
})

test('a national number is published at once and presented with its calling code after typing stops', () => {
  const field = identifierField()
  try {
    assert.equal(field.type('138 0013 8000'), false)
    assert.equal(field.published.at(-1), '+8613800138000')

    field.state.settle()
    assert.equal(field.state.isPhone.value, true)
    field.state.choose('GB')
    assert.equal(field.published.at(-1), '+4413800138000')

    // 编辑呈现的数字可以保留调用代码，直到文本不再是数字
    field.state.input({ target: { value: '138' } })
    assert.equal(field.state.isPhone.value, true)
    assert.equal(field.published.at(-1), '+44138')
    field.state.input({ target: { value: '138@' } })
    assert.equal(field.state.isPhone.value, false)
    assert.equal(field.published.at(-1), '138@')
  } finally {
    field.close()
  }
})

test('short digit runs and cleared fields stay plain text', () => {
  const field = identifierField()
  try {
    field.type('123456')
    field.state.settle()
    assert.equal(field.state.isPhone.value, false)
    assert.equal(field.published.at(-1), '123456')

    field.type('13800138000')
    field.state.settle()
    field.state.input({ target: { value: '' } })
    assert.equal(field.state.isPhone.value, false)
    assert.equal(field.published.at(-1), '')
  } finally {
    field.close()
  }
})

test('an explicit calling code moves into the selector while typing', () => {
  const field = identifierField()
  try {
    field.type('+44 20 7946 0958')
    assert.equal(field.state.isPhone.value, true)
    assert.equal(field.state.region.value, 'GB')
    assert.equal(field.published.at(-1), '+442079460958')
  } finally {
    field.close()
  }

  const prefilled = identifierField('+8613800138000')
  try {
    assert.equal(prefilled.state.isPhone.value, true)
    assert.equal(prefilled.state.raw.value, '13800138000')
    assert.deepEqual(prefilled.published, [])
  } finally {
    prefilled.close()
  }
})

test('the keyboard mode is fixed and the calling code is exposed only for phone numbers', async () => {
  /** 渲染一个初始标识符的字段 */
  function render(modelValue) {
    const globals = { useLocale, useSelectorFocus }
    return renderMarkup(component, globals, { modelValue, label: 'Identifier' }, {}, imports)
  }
  const email = await render('12345678@qq.com')
  assert.match(email, /inputmode="text"/)
  assert.match(email, /class="calling-code-slot"[^>]*aria-hidden="true"/)

  const number = await render('+8613800138000')
  assert.match(number, /inputmode="text"/)
  assert.match(number, /calling-code-visible/)
  assert.match(number, /aria-hidden="false"/)
})

test('phone classification needs a full national number unless the field already holds one', () => {
  assert.equal(phone.nationalPhone('123456'), false)
  assert.equal(phone.nationalPhone('1234567'), true)
  assert.equal(phone.nationalPhone('(020) 7946-0958'), true)
  assert.equal(phone.nationalPhone('12345678@qq.com'), false)
  assert.equal(phone.nationalPhone('+8613800138000'), false)
  assert.equal(phone.nationalPhone('138', true), true)
  assert.equal(phone.nationalPhone('', true), false)
  assert.deepEqual(phone.splitPhone('+8613800138000'), { region: 'CN', number: '13800138000' })
})
