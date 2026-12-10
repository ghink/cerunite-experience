import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as vue from 'vue'
import { loadSource } from './interaction-harness.mjs'
import { manualClock, renderMarkup } from './shell-fixtures.mjs'
import { rejection } from './test/api-failures.mjs'

const codeNotice = '若该地址可用于此操作，你将收到验证码，请查收。'

test('the delivery notice keeps a polite live region mounted before its message arrives', async () => {
  const path = 'layers/ui/app/components/DeliveryNotice.vue'
  const empty = await renderMarkup(path, {}, { message: '' })
  assert.match(empty, /^<div role="status" aria-live="polite" aria-atomic="true"><!--.*--><\/div>$/)

  const shown = await renderMarkup(path, {}, { message: codeNotice })
  assert.match(shown, /aria-live="polite"/)
  assert.ok(shown.includes(codeNotice))
})

test('a resend countdown follows elapsed time and stays idle after disposal', () => {
  const { advance, ...clock } = manualClock()
  const scope = vue.effectScope()
  const { useResendCooldown } = loadSource('layers/ui/app/composables/useResendCooldown.ts', {
    ...vue,
    ...clock,
  })
  const countdown = scope.run(useResendCooldown)

  countdown.start(90)
  advance(31)
  assert.equal(countdown.remaining.value, 59)
  countdown.start(200_000)
  assert.equal(countdown.remaining.value, 86_400)
  countdown.start(0)
  assert.equal(countdown.remaining.value, 0)

  countdown.start(30)
  scope.stop()
  assert.equal(countdown.remaining.value, 0)
  countdown.start(30)
  assert.equal(countdown.remaining.value, 0)
})

test('a resend countdown adopts the delay of a rate-limited request and ignores other failures', () => {
  const { advance, ...clock } = manualClock()
  const scope = vue.effectScope()
  const { useResendCooldown } = loadSource('layers/ui/app/composables/useResendCooldown.ts', {
    ...vue,
    ...clock,
  })
  const countdown = scope.run(useResendCooldown)

  for (const failure of [rejection(429), rejection(503, { retryAfter: 30 }), new Error('offline')])
    countdown.follow(failure)
  assert.equal(countdown.remaining.value, 0)

  countdown.follow(rejection(429, { retryAfter: 45 }))
  assert.equal(countdown.remaining.value, 45)
  advance(45)
  assert.equal(countdown.remaining.value, 0)
  scope.stop()
})
