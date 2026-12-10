import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import * as vue from 'vue'
import { loadSource, mountSetup } from './interaction-harness.mjs'

const require = createRequire(import.meta.url)
const { createRouter, createMemoryHistory, isNavigationFailure } = require('vue-router')
/** 提供受控的协议响应 */
function deferred() {
  let resolve, reject
  const promise = new Promise((accept, decline) => {
    resolve = accept
    reject = decline
  })
  return { promise, resolve, reject }
}

/** 执行组件操作并带有可观察的反馈 */
function feedback() {
  const busy = vue.ref(false),
    error = vue.ref(''),
    success = vue.ref('')
  /** 仅记录由主动操作返回的失败情况 */
  async function run(action) {
    if (busy.value) return
    busy.value = true
    try {
      await action()
    } catch (failure) {
      error.value = failure.message
    } finally {
      busy.value = false
    }
  }
  return { busy, error, success, run }
}

/** 提供浏览器离开、下载以及组件测试数据所需的真实路由器保护功能 */
async function environment() {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: ['/login', '/security', '/profile', '/admin'].map((path) => ({ path, component: {} })),
  })
  await router.push('/login')
  const events = new Map(),
    downloads = [],
    blobs = []
  let confirm = false

  // 使用可控制的离开提示来模拟浏览器窗口
  const browser = {
    /** 根据测试数据的判断，对离开提示作出响应 */
    confirm: () => confirm,
    /** 保留已独立注册的浏览器保护功能 */
    addEventListener(event, callback) {
      if (!events.has(event)) events.set(event, new Set())
      events.get(event).add(callback)
    },
    /** 移除仅离开组件的防护机制 */
    removeEventListener(event, callback) {
      events.get(event)?.delete(callback)
    },
  }

  // 提供框架和浏览器全局变量，由挂载的源读取
  const globals = {
    ...vue,
    /** 显示失败的消息 */
    apiErrorMessage: (failure) => failure.message,
    window: browser,
    useFeedback: feedback,

    /** 提供测试数据接口语言 */
    useLocale: () => ({
      /** 保留测试数据翻译关键词 */
      t: (value) => value,
    }),
    /** 忽略挂载的回调，除非有测试数据执行它们 */
    onMounted: () => {},
    /** 忽略卸载的回调 */
    onBeforeUnmount: () => {},
    /** 将组件的离开保护机制注册到真实路由器中 */
    onBeforeRouteLeave: (guard) => {
      const remove = router.beforeEach(() => guard())
      vue.onScopeDispose(remove)
    },

    document: {
      /** 在不打开浏览器的情况下捕获用户请求的下载内容 */
      createElement() {
        const anchor = {
          /** 记录请求的下载文件名 */
          click: () => downloads.push(anchor.download),
        }
        return anchor
      },
    },

    URL: {
      /** 保留下载的内容以供检查 */
      createObjectURL: (blob) => {
        blobs.push(blob)
        return 'blob:fixture'
      },
      /** 允许释放 fixture 对象地址 */
      revokeObjectURL: () => {},
    },
    /** 立即执行延迟的回调 */
    setTimeout: (callback) => callback(),
  }

  Object.assign(
    globals,
    loadSource('layers/ui/app/utils/saveFile.ts', globals),
    loadSource('layers/ui/app/composables/useOneTimeCredential.ts', {
      ...globals,
      /** 立即执行凭据所有者的回调函数 */
      onMounted: (callback) => callback(),
    }),
  )

  return {
    router,
    events,
    downloads,
    blobs,
    globals,
    /** 选择测试数据的明确退出决策 */
    allowDeparture(value) {
      confirm = value
    },

    /** 向每个挂载的所有者提供一个原生页面关闭事件 */
    unload() {
      let prevented = false
      const event = {
        /** 记录守卫阻止页面关闭的情况 */
        preventDefault: () => {
          prevented = true
        },
      }
      for (const callback of events.get('beforeunload') || []) callback(event)
      return prevented
    },
  }
}

/** 挂载安全页面的恢复代码形式，实现受控发布 */
function security(fixture, issue) {
  const calls = []
  const composables = 'layers/ui/app/composables/'
  const account = {
    user: vue.ref({ uid: 'first-user' }),
    /** 在不改变的情况下完成会话刷新 */
    refresh: async () => ({}),
  }
  const globals = {
    ...fixture.globals,
    /** 提供显示的账号品牌 */
    useBranding: () => ({ name: vue.ref('Fixture') }),
    /** 提供已登录的测试数据账号 */
    useAccount: () => account,

    /** 提供一个 SDK，该 SDK 记录每个操作并返回受控问题 */
    useCeruniteAPI: () => ({
      /** 记录一次操作 */
      call: (operation) => {
        calls.push(operation)
        return issue()
      },
    }),
  }
  Object.assign(
    globals,
    loadSource(composables + 'useOneTimeCode.ts', globals),
    loadSource(composables + 'useRecoveryCodes.ts', globals),
  )

  // 在两种形式中共享一个恢复代码所有者，因为页面需要这样做
  const scope = vue.effectScope()
  const recovery = scope.run(() => globals.useRecoveryCodes())
  const components = 'apps/account/app/components/'
  const regeneration = mountSetup(components + 'RecoveryCodeRegeneration.vue', globals, {
    recovery,
  })
  const enrolment = mountSetup(components + 'TotpEnrolment.vue', globals, { recovery })
  /** 处理这两种形式以及它们共同使用的恢复代码 */
  function close() {
    regeneration.close()
    enrolment.close()
    scope.stop()
  }
  return { recovery, regeneration: regeneration.state, enrolment: enrolment.state, calls, close }
}

test('recovery codes require explicit saving after download and cannot be overwritten by regeneration', async () => {
  const fixture = await environment()
  const owner = security(fixture, async () => ({
    recovery_codes: ['fixture-code-1', 'fixture-code-2'],
  }))
  await owner.regeneration.regenerate()
  assert.deepEqual(owner.recovery.codes.value, ['fixture-code-1', 'fixture-code-2'])
  owner.recovery.download()
  assert.deepEqual(fixture.downloads, ['recovery-codes.txt'])
  assert.equal(owner.recovery.pending.value, true)

  await owner.regeneration.regenerate()
  assert.deepEqual(owner.calls, ['postAccountRecoveryCodes'])
  assert.ok(isNavigationFailure(await fixture.router.push('/security')))
  assert.equal(fixture.unload(), true)
  owner.recovery.clear()
  await fixture.router.push('/security')
  assert.equal(fixture.unload(), false)
  owner.close()
  assert.deepEqual(owner.recovery.codes.value, [])
})

test('a recovery-code confirmation cannot restore credentials after disposal', async () => {
  const fixture = await environment(),
    reply = deferred()
  const owner = security(fixture, () => reply.promise)
  const confirming = owner.enrolment.confirm()
  assert.equal(fixture.unload(), true)
  assert.ok(isNavigationFailure(await fixture.router.push('/profile')))
  await owner.regeneration.regenerate()
  fixture.allowDeparture(true)
  await fixture.router.push('/profile')
  owner.close()
  reply.resolve({ recovery_codes: ['late-code'] })
  await confirming
  assert.deepEqual(owner.calls, ['postAccountTotpConfirm'])
  assert.deepEqual(owner.recovery.codes.value, [])
})

test('regeneration guards departure until the displayed replacement codes are acknowledged', async () => {
  const fixture = await environment()
  const reply = deferred()
  const owner = security(fixture, () => reply.promise)
  const regenerating = owner.regeneration.regenerate()
  assert.equal(fixture.unload(), true)
  assert.ok(isNavigationFailure(await fixture.router.push('/profile')))
  await owner.enrolment.confirm()
  assert.deepEqual(owner.calls, ['postAccountRecoveryCodes'])

  reply.resolve({ recovery_codes: ['replacement'] })
  await regenerating
  assert.deepEqual(owner.recovery.codes.value, ['replacement'])
  assert.equal(fixture.unload(), true)
  owner.recovery.clear()
  assert.equal(fixture.unload(), false)
  owner.close()
})
