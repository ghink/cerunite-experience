import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as vue from 'vue'
import { loadSource, mountSetup } from './interaction-harness.mjs'
import { deferred, renderMarkup, useLocale } from './shell-fixtures.mjs'

const source = 'layers/ui/app/components/OneTimeSecret.vue'
const presentation = { title: 'Save the secret', hint: 'Shown once', label: 'Secret' }

/** 安装秘密显示功能，附带录制剪贴板、下载目标和父级 */
function secretDisplay(clipboard) {
  const downloads = []
  const acknowledged = []
  const props = vue.reactive({ value: 'first-secret', lines: false, ...presentation })

  // 模拟浏览器的剪贴板和下载链接
  const browser = {
    navigator: { clipboard },
    document: {
      /** 创建一条链接，用于记录将要下载的文件 */
      createElement: () => {
        const link = {
          /** 记录请求的下载行为 */
          click: () => downloads.push({ name: link.download, address: link.href }),
        }
        return link
      },
    },

    URL: {
      /** 返回对象地址对应的文本内容 */
      createObjectURL: (blob) => blob,
      /** 忽略 fixture 地址的发布 */
      revokeObjectURL: () => {},
    },
    /** 忽略 测试数据 地址的延迟释放 */
    setTimeout: () => {},
  }

  // 为显示器安装一个记录确认的父对象
  const component = mountSetup(
    source,
    { ...browser, ...loadSource('layers/ui/app/utils/saveFile.ts', browser) },
    props,
    {},
    {
      /** 记录发布给父级的确认信息 */
      acknowledged: () => acknowledged.push(true),
    },
  )
  return { ...component, props, downloads, acknowledged }
}

test('the secret is concealed until shown and offers a download only when a file name is given', async () => {
  const globals = { ...vue, useLocale }
  const concealed = await renderMarkup(source, globals, { value: 'private', ...presentation })
  assert.match(concealed, /type="password"/)
  assert.match(concealed, /readonly/)
  assert.doesNotMatch(concealed, /下载/)

  const named = { value: 'private', filename: 'ticket.txt', ...presentation }
  assert.match(await renderMarkup(source, globals, named), /下载/)
  assert.equal(await renderMarkup(source, globals, { value: '', ...presentation }), '<!--v-if-->')
})

test('copying reports its outcome and a refused clipboard asks for a manual copy', async () => {
  const copied = []
  const display = secretDisplay({
    /** 记录复制的值 */
    writeText: async (value) => copied.push(value),
  })

  try {
    await display.state.copy()
    assert.deepEqual(copied, ['first-secret'])
    assert.equal(display.state.failed.value, false)
    assert.equal(display.state.outcome.value, '已复制，请立即存入安全位置。')
  } finally {
    display.close()
  }

  const refused = secretDisplay({
    /** 拒绝剪贴板访问 */
    writeText: async () => {
      throw new Error('denied')
    },
  })
  try {
    await refused.state.copy()
    assert.equal(refused.state.failed.value, true)
    assert.equal(refused.state.outcome.value, '无法复制，请显示后手动复制。')
  } finally {
    refused.close()
  }
})

test('a replaced secret receives no outcome from an unfinished clipboard write', async () => {
  for (const accepted of [true, false]) {
    const pending = deferred()
    const display = secretDisplay({
      /** 在屏幕上显示新的凭据之前，保持剪贴板中的写入内容 */
      writeText: () => pending.promise,
    })
    try {
      const copying = display.state.copy()
      display.props.value = 'second-secret'
      await vue.nextTick()
      if (accepted) pending.resolve()
      else pending.reject()
      await copying
      assert.equal(display.state.outcome.value, '')
      assert.equal(display.state.failed.value, false)
    } finally {
      display.close()
    }
  }
})

test('a download carries the secret under the given name and a replacement secret is concealed again', async () => {
  const display = secretDisplay({})

  try {
    display.props.filename = 'ticket.txt'
    display.state.download()
    assert.equal(display.downloads[0].name, 'ticket.txt')
    assert.equal(await display.downloads[0].address.text(), 'first-secret')
    display.state.requestClose()
    assert.equal(display.state.confirmingClose.value, true)
    assert.equal(display.acknowledged.length, 0)
    assert.match(display.state.outcome.value, /请确认文件已保存/)

    display.state.reveal.value = true
    display.props.value = 'second-secret'
    await vue.nextTick()
    assert.equal(display.state.reveal.value, false)
    assert.equal(display.state.outcome.value, '')

    display.state.requestClose()
    assert.equal(display.state.confirmingClose.value, true)
    assert.equal(display.acknowledged.length, 0)
    display.state.confirmClose()
    assert.equal(display.acknowledged.length, 1)
  } finally {
    display.close()
  }
})
