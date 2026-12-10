import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { test } from 'node:test'
const require = createRequire(import.meta.url)
const ts = require('typescript')
const exports = {}
new Function(
  'exports',
  'require',
  ts.transpileModule(
    readFileSync(new URL('../layers/ui/app/composables/useToasts.ts', import.meta.url), 'utf8'),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
  ).outputText,
)(exports, require)
/** 提供由手动时钟控制的 Toast 存储 */
function fixture() {
  let now = 0,
    sequence = 0
  const tasks = new Map()
  const store = exports.createToastStore({
    /** 报告当前测试数据的时间 */
    now: () => now,
    /** 记录 Toast 计时器何时触发 */
    set: (callback, delay) => {
      const id = ++sequence
      tasks.set(id, { callback, at: now + delay })
      return id
    },
    /** 取消已取消的测试数据计时器 */
    clear: (id) => tasks.delete(id),
  })
  /** 在推进测试数据时钟后，运行后续的计时器 */
  function advance(ms) {
    now += ms
    for (const [id, task] of [...tasks])
      if (task.at <= now) {
        tasks.delete(id)
        task.callback()
      }
  }
  return { store, advance, tasks }
}
test('success expires at four seconds; errors allow seven seconds to read', () => {
  const { store, advance } = fixture()
  store.show('success', 'Saved')
  const error = store.show('error', 'Action needs another sign-in')
  advance(3999)
  assert.equal(store.items.value.length, 2)
  advance(1)
  assert.deepEqual(
    store.items.value.map((item) => item.id),
    [error],
  )
  advance(3000)
  assert.equal(store.items.value.length, 0)
})
test('pointer and focus pause independently and preserve remaining time', () => {
  const { store, advance } = fixture()
  const id = store.show('error', 'Long message')
  advance(2000)
  store.pause(id, 'pointer')
  store.pause(id, 'focus')
  advance(20000)
  store.resume(id, 'pointer')
  advance(20000)
  assert.equal(store.items.value.length, 1)
  store.resume(id, 'focus')
  advance(4999)
  assert.equal(store.items.value.length, 1)
  advance(1)
  assert.equal(store.items.value.length, 0)
})
test('duplicate feedback is announced once, queue eviction clears timers', () => {
  const { store, tasks } = fixture()
  const first = store.show('error', 'Same failure')
  assert.equal(store.show('error', 'Same failure'), first)
  assert.equal(store.items.value.length, 1)
  store.show('success', 'Second')
  store.show('error', 'Third')
  store.show('success', 'Fourth')
  assert.equal(store.items.value.length, 3)
  assert.equal(tasks.size, 3)
  assert.ok(!store.items.value.some((item) => item.id === first))
})
test('manual dismissal clears timer and identical failures can be shown again', () => {
  const { store, tasks, advance } = fixture()
  const id = store.show('error', 'Retry failed')
  store.dismiss(id)
  assert.equal(tasks.size, 0)
  store.show('error', 'Retry failed')
  advance(7000)
  assert.equal(store.items.value.length, 0)
  assert.equal(store.show('success', '  '), undefined)
})
