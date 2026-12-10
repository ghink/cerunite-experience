import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as vue from 'vue'
import { loadSource } from './interaction-harness.mjs'
import { useLocale } from './shell-fixtures.mjs'

/** 读取可变草稿和公共最低值的真实密码策略 */
function passwordForm(minimum) {
  const config = vue.ref({ password_min_length: minimum })
  const draft = vue.ref('')
  const policy = loadSource('layers/ui/app/composables/usePasswordPolicy.ts', {
    ...loadSource('layers/ui/app/composables/inputValidity.ts'),
    ...vue,
    useLocale,
    /** 提供可修改的公共配置 */
    usePublicConfig: () => ({ data: config }),
  })
  return { config, draft, ...policy.usePasswordPolicy(draft) }
}

test('password inputs read a changed public policy without replacing entered drafts', () => {
  const { config, draft, lengthError } = passwordForm(20)
  draft.value = 'x'.repeat(20)
  assert.equal(lengthError.value, '')
  config.value.password_min_length = 24
  assert.match(lengthError.value, /24/)
  assert.equal(draft.value.length, 20)
})

test('new password limits count Unicode code points and UTF-8 bytes independently', () => {
  const { draft, lengthError } = passwordForm(12)
  assert.equal(lengthError.value, '')
  draft.value = '🔑'.repeat(6)
  assert.match(lengthError.value, /12/)
  for (const value of ['🔑'.repeat(12), '🔑'.repeat(32), '字'.repeat(42) + 'ab', 'x'.repeat(128)]) {
    draft.value = value
    assert.equal(lengthError.value, '')
  }
  for (const value of ['🔑'.repeat(32) + 'x', '字'.repeat(43), 'x'.repeat(129)]) {
    draft.value = value
    assert.match(lengthError.value, /128/)
  }
})
