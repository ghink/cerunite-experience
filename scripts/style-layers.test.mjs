// cspell:ignore color
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import {
  childLayerOrder,
  declaredDirectlyInLayer,
  classRulesOutsideLayers,
} from './style-layers.mjs'

const stylesheet = readFileSync(
  new URL('../layers/ui/app/assets/main.css', import.meta.url),
  'utf8',
)

test('first-party component classes stay inside a cascade layer below utilities', () => {
  assert.deepEqual(classRulesOutsideLayers(stylesheet), [])
  assert.deepEqual(childLayerOrder(stylesheet, 'utilities'), ['daisyui', 'elements', 'components'])
  for (const name of ['btn-ghost', 'panel', 'muted', 'field', 'pill', 'feedback-toast']) {
    assert.match(
      stylesheet,
      new RegExp(`@layer utilities\\.components \\{[\\s\\S]*\\n  \\.${name}[ ,]`),
      `.${name} must be a layered component class`,
    )
  }
})

test('layer inspection recognises classes outside layers, nested conditions and direct utilities', () => {
  const sample = [
    '@layer utilities{@layer daisyui.l1{.btn{color:red}}.text-error{color:blue}}',
    '@layer utilities{@layer elements,components;}',
    '@layer utilities.components{.btn-ghost{color:grey}}',
    ':root{--tone:1}',
    '@media (min-width:1px){.panel{border:0}}',
    '.muted,.eyebrow{color:grey}',
    '.scoped[data-v-1234]{color:grey}',
  ].join('')

  assert.deepEqual(classRulesOutsideLayers(sample), ['.panel', '.muted,.eyebrow'])
  assert.deepEqual(childLayerOrder(sample, 'utilities'), ['daisyui', 'elements', 'components'])
  assert.equal(declaredDirectlyInLayer(sample, 'utilities', '.text-error'), true)
  assert.equal(declaredDirectlyInLayer(sample, 'utilities', '.btn'), false)
  assert.equal(declaredDirectlyInLayer(sample, 'utilities', '.btn-ghost'), false)
})
