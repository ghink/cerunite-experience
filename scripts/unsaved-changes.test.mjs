import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import * as vue from 'vue'
import { loadSource, mountSetup } from './interaction-harness.mjs'

const require = createRequire(import.meta.url)
const { createRouter, createMemoryHistory, isNavigationFailure } = require('vue-router')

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

test('unsaved changes share route and browser departure guards and release listeners on disposal', async () => {
  const fixture = await environment(),
    pending = vue.ref(false)
  const guards = loadSource('layers/ui/app/composables/useUnsavedChangesGuard.ts', {
    ...fixture.globals,
    /** 立即执行守护者所有者的回调 */
    onMounted: (callback) => callback(),
  })
  const scope = vue.effectScope()
  scope.run(() => guards.useUnsavedChangesGuard(() => pending.value))
  assert.equal(fixture.unload(), false)
  pending.value = true
  assert.ok(isNavigationFailure(await fixture.router.push('/profile')))
  assert.equal(fixture.unload(), true)
  fixture.allowDeparture(true)
  await fixture.router.push('/profile')
  assert.equal(fixture.router.currentRoute.value.path, '/profile')
  scope.stop()
  assert.equal(fixture.events.get('beforeunload').size, 0)
})

test('both settings pages reject route departure while their loaded draft has unsaved changes', async () => {
  for (const page of ['settings', 'messaging']) {
    const fixture = await environment()
    const drafts = loadSource('layers/ui/app/composables/useFormDraft.ts', vue)

    // 将页面挂载到已加载的设置修订版本上
    const component = mountSetup(
      `apps/account/app/pages/admin/${page}.vue`,
      {
        ...fixture.globals,
        ...drafts,
        /** 立即评估翻译后的值 */
        useTranslated: (factory) => factory(),
        /** 无需查询即可提供路由 */
        useRoute: () => ({ query: {} }),
        /** 供应惰性品牌应用 */
        useBranding: () => ({
          /** 忽略应用的品牌标识 */
          apply: () => {},
        }),

        /** 提供客户端输入的设置信息 */
        useCeruniteAPI: () => ({
          /** 返回存储的设置版本 */
          call: async () => ({
            revision: 1,
            block_words: [],
            allowed_email_domains: [],
            blocked_email_domains: [],
            message_routes: { email: {}, sms: {} },
            message_priority: { email: [], sms: [] },
            code_mail_templates: {},
            sms_templates: {},
            default_locale: 'en',
          }),
        }),
      },
      {},
      { '~/utils/messageSettings': loadSource('apps/account/app/utils/messageSettings.ts') },
    )

    // 编辑已加载的草稿，并尝试留下
    await component.state.load()
    assert.equal(component.state.formDraft.dirty.value, false)
    if (page === 'settings') component.state.words.value = 'Unsaved word'
    else component.state.settings.value.default_locale = 'zh-CN'
    assert.ok(isNavigationFailure(await fixture.router.push('/admin')))
    fixture.allowDeparture(true)
    await fixture.router.push('/admin')
    assert.equal(fixture.router.currentRoute.value.path, '/admin')
    component.close()
  }
})
