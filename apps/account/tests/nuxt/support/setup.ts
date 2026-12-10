import { enableAutoUnmount } from '@vue/test-utils'
import { afterEach, beforeEach } from 'vitest'
import { backend } from './backend'

// 在评估此模块之后，应用将启动，因此它的第一个读取操作就已经到达了伪后端
globalThis.fetch = (input, init) => backend.receive(input, init)
beforeEach(() => {
  backend.reset()
})

// 验证旧视图未卸载时后续导航会重复渲染
enableAutoUnmount(afterEach)
