import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import * as vue from 'vue'

const require = createRequire(import.meta.url)
const ts = require('typescript')
const { parse, compileScript } = require('vue/compiler-sfc')
const messages = require('../layers/ui/app/i18n/zh-CN.json')

/** 在将接口消息传递给未翻译的测试数据之前进行解析 */
export function fixtureMessage(key) {
  return messages[key] ?? key
}

/** 读取一个源模块，该模块为生产版本，可以选择仅保留指定声明的部分 */
function readSource(path, declarations) {
  const source = readFileSync(new URL('../' + path, import.meta.url), 'utf8').replaceAll(
    'import.meta.dev',
    'false',
  )
  if (!declarations) return source
  const ast = ts.createSourceFile(path, source, ts.ScriptTarget.Latest)
  return ast.statements
    .filter((node) => declarations.includes(node.name?.text))
    .map((node) => node.getText(ast))
    .join('\n')
}

/** 通过提供的窗口提示确认答案，在没有提示的情况下接受答案 */
function promptConfirmation(browser) {
  return {
    /** 将决策的消息传递给测试数据 */
    confirm: (request) => (browser?.confirm ? browser.confirm(request.message) : true),
  }
}

/** 直接读取资源以使用测试数据，无需 Nuxt 应用 */
function directResourceReads() {
  return {
    /** 请求当前资源 */
    read: (_key, receive) => receive(),
    /** 请求指定的目录页面及其过滤器和取消信号 */
    readPage: (_catalogue, query, receive, signal) => receive(query, signal),
    /** 让后续的读取保持独立性 */
    invalidate() {},
  }
}

/** 针对明确的浏览器和 Nuxt 依赖编译源模块 */
export function loadSource(path, globals = {}, declarations, inlineTemplate = false, imports = {}) {
  let source = readSource(path, declarations)
  if (path.endsWith('.vue'))
    source = compileScript(parse(source).descriptor, { id: path, inlineTemplate }).content
  const output = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText

  const result = {}
  const named = {
    onBeforeRouteUpdate: ignored,
    /** 通过测试数据窗口确认供应情况 */
    useConfirmation: () => promptConfirmation(globals.window),
    useResourceReads: directResourceReads,
    ...Object.fromEntries(
      Object.entries(globals).filter(([key]) => /^[A-Za-z_$][\w$]*$/.test(key)),
    ),
  }
  if (named.useLocale) {
    const locale = named.useLocale
    /** 提供原始副本以测试用于比较未翻译文本的测试数据 */
    named.useLocale = (...args) => {
      const result = locale(...args)

      return {
        ...result,
        /** 查找稳定接口键的测试数据文本 */
        t: (key, parameters) => result.t(fixtureMessage(key), parameters),
      }
    }
  }
  /** 在安装依赖项之前，显式解析提供的源导入内容 */
  function resolveImport(specifier) {
    if (Object.hasOwn(imports, specifier)) return imports[specifier]
    if (specifier.startsWith('.'))
      return createRequire(new URL('../' + path, import.meta.url))(specifier)
    return require(specifier)
  }
  new Function('require', 'exports', ...Object.keys(named), output)(
    resolveImport,
    result,
    ...Object.values(named),
  )
  return result
}

/** 忽略挂载组件之外的生命周期、元数据或提供方注册 */
function ignored() {}

/** 返回接口文本，保持不变 */
function untranslated(value) {
  return value
}

/** 提供一个空的公共配置，其新鲜度不由测试数据跟踪 */
function detachedPublicConfiguration() {
  return { data: vue.ref(null), invalidate: ignored }
}

/** 提供测试数据接口语言，无需翻译 */
function useLocale() {
  return { t: untranslated, locale: vue.ref('en') }
}

/** 接受测试脚本未预设响应的浏览器提示 */
function accepted() {
  return true
}

/** 评估一次翻译后的值表 */
function evaluated(factory) {
  return factory()
}

/** 为隔离的测试环境提供无祖先编辑器的配置 */
function inject() {
  return null
}

/** 为测试数据提供一个稳定的可访问标识符 */
function useId() {
  return 'fixture'
}

/** 返回由调用方按需持有的共享状态 */
function detachedState(key, initial) {
  return vue.ref(initial())
}

/** 显示测试数据失败的公开或稳定文本 */
function failureText(failure) {
  return failure.publicMessage || failure.message
}

/** 提供会话恢复功能，即使读取失败也不会出现错误声明 */
function unclaimedRecovery() {
  return {
    /** 不捕获任何上下文 */
    context: () => ({}),
    /** 将每个失败留给遇到它的读者 */
    request: () => false,
    /** 清除无所有者 */
    clear: ignored,
  }
}

/** 在仅提供路由的页面中添加地址辅助功能 */
function loadAddressHelpers(dependencies) {
  const detachedPage = { navigateTo: ignored, useState: detachedState }
  for (const name of ['useRouteQuery', 'useRouteTab', 'useListReturn']) {
    if (dependencies[name]) continue
    const source = `layers/ui/app/composables/${name}.ts`
    Object.assign(dependencies, loadSource(source, { ...detachedPage, ...dependencies }))
  }
}

/** 为仅通过测试提供 SDK 的组件添加可替换读取 */
function loadReads(dependencies) {
  if (dependencies.useLatestQuery) return
  const recovery = { apiErrorMessage: failureText, useReauthentication: unclaimedRecovery }
  const source = 'layers/ui/app/composables/useLatestQuery.ts'
  Object.assign(dependencies, loadSource(source, { ...recovery, ...dependencies }))
}

/** 收集挂载组件设置所依赖的共享辅助工具 */
function setupDependencies(globals) {
  const dependencies = {
    ...vue,
    useLocale,
    usePublicConfig: detachedPublicConfiguration,
    definePageMeta: ignored,
    useHead: ignored,
    onMounted: ignored,
    onBeforeUnmount: ignored,
    onBeforeRouteLeave: ignored,
    useTranslated: evaluated,
    useId,
    ...globals,
  }

  const composables = 'layers/ui/app/composables/'
  loadAuthenticationHelpers(dependencies, composables, globals)
  loadConfigurationHelpers(dependencies, composables)
  if (!globals.useOneTimeCredential) loadCredentialHelpers(dependencies, composables)
  loadAddressHelpers(dependencies)

  loadReads(dependencies)
  if (dependencies.useFeedback && !dependencies.useConfirmedMutation)
    Object.assign(dependencies, loadSource(`${composables}useConfirmedMutation.ts`, dependencies))
  if (!dependencies.usePagedQuery)
    Object.assign(dependencies, loadSource(`${composables}usePagedQuery.ts`, dependencies))
  Object.assign(dependencies, loadSource(`${composables}useApplicationScopes.ts`, dependencies))

  // 加载共享的消息模板和草稿转换
  Object.assign(dependencies, loadSource('layers/ui/app/utils/messageTemplates.ts', dependencies))
  Object.assign(dependencies, loadSource('layers/ui/app/utils/draftRebase.ts'))

  // 加载那些允许管理员读取数据的应用适配器
  const application = 'apps/account/app/composables/'
  Object.assign(dependencies, loadSource(`${application}useApplicationDirectory.ts`, dependencies))
  Object.assign(dependencies, loadSource(`${application}useConnectorDirectory.ts`, dependencies))
  Object.assign(dependencies, loadSource(`${application}useConnectorChoices.ts`, dependencies))
  Object.assign(dependencies, loadSource(`${application}useInstanceSettings.ts`, dependencies))
  Object.assign(dependencies, loadSource(`${application}useSettingsRevision.ts`, dependencies))
  return dependencies
}

/** 加载身份验证流程，并允许测试数据提供其会话读取器 */
function loadAuthenticationHelpers(dependencies, composables, globals) {
  const guard = loadSource(`${composables}useAttemptGuard.ts`, vue)
  Object.assign(
    dependencies,
    guard,
    loadSource(`${composables}useAuthenticationFlow.ts`, { ...vue, ...guard }),
    globals,
  )

  // 明确提供全局变量的辅助函数仍然可以替换
  Object.assign(
    dependencies,
    loadSource(`${composables}useInterfaceErrors.ts`, { useLocale: dependencies.useLocale }),
    loadSource(`${composables}useResendCooldown.ts`, dependencies),
  )
  Object.assign(dependencies, globals)

  if (!dependencies.useAuthenticationCompletion)
    Object.assign(
      dependencies,
      loadSource(`${composables}useAuthenticationCompletion.ts`, dependencies),
    )
}

/** 加载验证和草稿措施，以防止实际配置字段代码出现错误 */
function loadConfigurationHelpers(dependencies, composables) {
  const fields = loadSource('layers/ui/app/utils/configurationFields.ts', dependencies)
  Object.assign(
    dependencies,
    loadSource(
      `${composables}useConfigurationValidation.ts`,
      { ...dependencies, provide: ignored, inject, useId },
      undefined,
      false,
      { '../utils/configurationFields': fields },
    ),
  )
  Object.assign(dependencies, loadSource(`${composables}useUnsavedChangesGuard.ts`, dependencies))
}

/** 加载使用测试数据窗口及其事件处理器的凭据保留功能 */
function loadCredentialHelpers(dependencies, composables) {
  const browser = { addEventListener: ignored, removeEventListener: ignored, confirm: accepted }
  Object.assign(
    dependencies,
    loadSource(`${composables}useOneTimeCredential.ts`, {
      ...dependencies,
      window: { ...browser, ...dependencies.window },
    }),
  )
}

/** 在一次性使用的 Vue 作用域内实例化实际组件设置 */
export function mountSetup(path, globals = {}, props = {}, imports = {}, events = {}) {
  const scope = vue.effectScope()
  const component = loadSource(path, setupDependencies(globals), undefined, false, imports).default
  /** 将组件事件传递给明确指定的父处理程序 */
  function emit(event, ...values) {
    events[event]?.(...values)
  }
  /** 释放组件的作用域及其效果 */
  function close() {
    scope.stop()
  }

  const state = scope.run(() => component.setup(props, { expose: ignored, emit }))
  return { state, close }
}

/** 为不绘制任何内容的渲染器提供替代元素 */
function detachedNode() {
  return {}
}

/** 报告称一个分离节点没有邻居 */
function noNode() {
  return null
}

const detached = vue.createRenderer({
  insert: ignored,
  remove: ignored,
  patchProp: ignored,
  setText: ignored,
  setElementText: ignored,
  createElement: detachedNode,
  createText: detachedNode,
  createComment: detachedNode,
  parentNode: noNode,
  nextSibling: noNode,
})

/** 为接收组件事件的监听器属性命名 */
function listenerName(event) {
  return 'on' + event[0].toUpperCase() + event.slice(1)
}

/** 将组件挂载为具有有效模型绑定、生命周期钩子和发出事件的真实实例 */
export function mountInstance(path, globals = {}, props = {}, imports = {}, events = {}) {
  const lifecycle = { onMounted: vue.onMounted, onBeforeUnmount: vue.onBeforeUnmount }
  const dependencies = setupDependencies({ ...lifecycle, ...globals })
  const component = loadSource(path, dependencies, undefined, false, imports).default
  const setup = component.setup
  const mounted = { state: undefined }
  const listeners = Object.fromEntries(
    Object.entries(events).map(([event, handler]) => [listenerName(event), handler]),
  )

  // 捕获设置绑定，不绘制任何内容，因为只观察状态和事件
  component.setup = (received, context) => (mounted.state = setup(received, context))
  component.render = noNode
  const app = detached.createApp({
    /** 使用当前的属性和监听器渲染组件 */
    render: () => vue.h(component, { ...props, ...listeners }),
  })
  app.mount(detachedNode())

  /** 卸载组件并清除其效果 */
  function close() {
    app.unmount()
  }
  return { state: mounted.state, close }
}
