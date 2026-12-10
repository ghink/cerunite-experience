import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as vue from 'vue'
import { loadSource } from './interaction-harness.mjs'

test('selector dismissal restores its trigger for selection and Escape but respects an outside target', async () => {
  const hooks = new Map()
  let focused

  const trigger = {
    /** 记录触发事件作为重点元素 */
    focus: () => {
      focused = trigger
    },
  }
  const option = {
    /** 记录选项作为重点元素 */
    focus: () => {
      focused = option
    },
  }
  const outside = {
    /** 记录外部目标为关注元素 */
    focus: () => {
      focused = outside
    },
  }

  const selectors = loadSource('layers/ui/app/composables/useSelectorFocus.ts', {
    ...vue,
    /** 立即执行选择器的挂载回调 */
    onMounted: (handler) => handler(),
    document: {
      /** 通过事件名称保留选择器的文档监听器 */
      addEventListener: (name, handler) => hooks.set(name, handler),
      /** 释放选择器的文档监听器 */
      removeEventListener: (name) => hooks.delete(name),
    },
  })
  const scope = vue.effectScope()
  const selector = scope.run(() => selectors.useSelectorFocus(() => option))
  selector.trigger.value = trigger
  selector.root.value = {
    /** 将选项和触发器视为选择器内容 */
    contains: (target) => target === option || target === trigger,
  }

  // 在选择关闭选择器后恢复触发器
  await selector.toggle()
  assert.equal(focused, option)
  selector.close()
  await vue.nextTick()
  assert.equal(focused, trigger)

  // 在退出后恢复触发器
  await selector.toggle()
  let prevented = false
  selector.escape({
    /** 记录“Escape”事件被拦截 */
    preventDefault: () => {
      prevented = true
    },
    /** 提供测试数据事件传播钩子 */
    stopPropagation() {},
  })
  await vue.nextTick()
  assert.equal(prevented, true)
  assert.equal(focused, trigger)

  // 在选择器开放时，尊重选定的外部目标
  await selector.toggle()
  hooks.get('pointerdown')({ target: outside })
  outside.focus()
  await vue.nextTick()
  assert.equal(focused, outside)

  // 尊重在待定恢复过程中选定的外部目标
  await selector.toggle()
  selector.close()
  hooks.get('pointerdown')({ target: outside })
  outside.focus()
  await vue.nextTick()
  assert.equal(focused, outside)

  // 取消恢复操作，并释放监听器
  await selector.toggle()
  selector.close()
  scope.stop()
  outside.focus()
  await vue.nextTick()
  assert.equal(focused, outside)
  assert.equal(hooks.size, 0)
})
