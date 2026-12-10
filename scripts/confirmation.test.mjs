// cspell:ignore dialog
import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as vue from 'vue'
import { loadSource, mountSetup } from './interaction-harness.mjs'
import { renderMarkup, useLocale } from './shell-fixtures.mjs'

const application = {}
const confirmation = loadSource('layers/ui/app/composables/useConfirmation.ts', {
  ...vue,
  /** 提供拥有开放决策的应用程序 */
  useNuxtApp: () => application,
})
const request = {
  title: 'Delete the application',
  message: 'This cannot be undone',
  action: 'Delete',
}
const appDialogue = 'layers/ui/app/components/AppDialogue.vue'

/** 将对话与一个原生模态替代组件进行挂载，该组件会记录其状态和焦点 */
function dialogue() {
  const focused = []
  const component = mountSetup('layers/ui/app/components/ConfirmationDialogue.vue', confirmation)
  const modal = {
    open: false,
    /** 打开测试数据模态窗口 */
    showModal() {
      modal.open = true
    },
    /** 关闭测试数据模态窗口 */
    close() {
      modal.open = false
    },
  }
  component.state.modal.value = modal

  // 记录当决策开始时哪个控制项获得焦点
  component.state.decline.value = {
    /** 记录关注于控制的减弱 */
    focus: () => focused.push('decline'),
  }
  component.state.phraseInput.value = {
    /** 记录关注字段 */
    focus: () => focused.push('phrase'),
  }
  return { ...component, modal, focused }
}

test('a decision resolves with its answer and a newer decision declines the one still open', async () => {
  const { confirm, answer, pending } = confirmation.useConfirmation()
  const first = confirm(request)
  assert.equal(pending.value.title, 'Delete the application')

  const second = confirm({ ...request, title: 'Rotate the secret' })
  assert.equal(await first, false)
  assert.equal(pending.value.title, 'Rotate the secret')

  answer(true)
  assert.equal(await second, true)
  assert.equal(pending.value, null)
  answer(true)
})

test('the dialogue opens on the safe control and closes with the answer', async () => {
  const view = dialogue()
  const { confirm } = confirmation.useConfirmation()

  try {
    const decision = confirm({ ...request, danger: true })
    await vue.nextTick()
    await vue.nextTick()
    assert.equal(view.modal.open, true)
    assert.deepEqual(view.focused, ['decline'])

    view.state.accept()
    assert.equal(await decision, true)
    await vue.nextTick()
    assert.equal(view.modal.open, false)
  } finally {
    view.close()
  }
})

test('a decision that requires its phrase cannot be confirmed until the phrase is entered', async () => {
  const view = dialogue()
  const { confirm, pending } = confirmation.useConfirmation()

  try {
    const decision = confirm({ ...request, phrase: 'target-uid' })
    await vue.nextTick()
    await vue.nextTick()
    assert.deepEqual(view.focused, ['phrase'])
    assert.equal(view.state.ready.value, false)
    view.state.accept()
    assert.ok(pending.value)

    view.state.entered.value = 'target-uid'
    assert.equal(view.state.ready.value, true)
    view.state.accept()
    assert.equal(await decision, true)
  } finally {
    view.close()
  }
})

test('the dialogue names the decision, marks a dangerous action and asks for the phrase', async () => {
  const globals = { ...vue, ...confirmation, useLocale }
  const { confirm, answer } = confirmation.useConfirmation()
  const decision = confirm({ ...request, danger: true, phrase: 'target-uid' })

  const markup = await renderMarkup(
    'layers/ui/app/components/ConfirmationDialogue.vue',
    globals,
    {},
    { AppDialogue: loadSource(appDialogue, globals, undefined, true).default },
  )
  assert.match(markup, /aria-labelledby="confirmation-title"/)
  assert.match(markup, /Delete the application/)
  assert.match(markup, /This cannot be undone/)
  assert.match(markup, /btn-error/)
  assert.match(markup, /placeholder="target-uid"/)
  assert.match(markup, /disabled/)

  answer(false)
  assert.equal(await decision, false)
})

test('modal dismissal uses the owner policy and cannot interrupt a protected action', async () => {
  const props = vue.reactive({ labelledBy: 'title', blocked: true, dismiss: undefined })
  let closes = 0
  const view = mountSetup(
    appDialogue,
    { useLocale },
    props,
    {},
    {
      /** 统计仍属于已结束对话的事件数量 */
      close: () => closes++,
    },
  )

  const modal = {
    open: false,
    /** 标记原生元素为开放状态 */
    showModal() {
      modal.open = true
    },
    /** 标记原生元素已关闭 */
    close() {
      modal.open = false
    },
  }
  try {
    view.state.element.value = modal
    view.state.showModal()
    view.state.requestDismissal()

    assert.equal(modal.open, true)
    props.blocked = false
    let attempts = 0
    /** 在开放草稿被其所有者考虑驳回时，暂不处理 */
    props.dismiss = () => attempts++
    view.state.requestDismissal()
    assert.equal(attempts, 1)
    assert.equal(modal.open, true)
    props.dismiss = undefined
    view.state.requestDismissal()
    assert.equal(modal.open, false)
    view.state.showModal()
    view.state.closed()
    assert.equal(closes, 0)
    view.state.close()
    view.state.closed()
    assert.equal(closes, 1)
  } finally {
    view.close()
  }
})
