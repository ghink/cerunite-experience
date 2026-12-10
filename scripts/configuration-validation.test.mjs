import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createRequire } from 'node:module'
import * as vue from 'vue'
import { loadSource, mountSetup } from './interaction-harness.mjs'

const require = createRequire(import.meta.url)
const { ApiError, ErrApiRejected } = require('@cerunite/sdk/api')
const errors = loadSource('layers/ui/app/composables/useInterfaceErrors.ts', {
  /** 为类别断言提供字面接口消息 */
  useLocale: () => ({
    /** 保留测试数据的原始消息 */
    t: (value) => value,
  }),
})
const fields = loadSource('layers/ui/app/utils/configurationFields.ts')

/** 创建一个具有可观察的访问性和焦点效果的原生控件 */
function controlFixture(field, valid = true) {
  const attributes = new Map([['aria-describedby', 'existing-help']])
  const messages = []
  const node = vue.markRaw({
    dataset: { validationField: field },
    validity: { valid },
    willValidate: true,
    validationMessage: 'Choose a permitted value',
    focused: 0,
    /** 在识别出拥有编辑权限的编辑者之后，记录焦点 */
    focus() {
      this.focused++
    },

    /** 读取现有的可访问性属性 */
    getAttribute(name) {
      return attributes.get(name) ?? null
    },
    /** 应用验证可访问性属性 */
    setAttribute(name, value) {
      attributes.set(name, value)
    },
    /** 移除仅请求的验证属性 */
    removeAttribute(name) {
      attributes.delete(name)
    },

    /** 在输入字段旁边记录一条消息 */
    insertAdjacentElement(position, element) {
      assert.equal(position, 'afterend')
      messages.push(element)
    },

    ownerDocument: {
      /** 以纯文本创建消息节点，防止消息内容被解析成标记 */
      createElement() {
        return {
          /** 存储实时区域角色 */
          setAttribute(name, value) {
            this[name] = value
          },
          /** 标记已删除的消息以进行清理断言检查 */
          remove() {
            this.removed = true
          },
        }
      },
    },
  })

  const form = vue.markRaw({
    /** 仅通过静态选择器返回已知的控件 */
    querySelectorAll(selector) {
      assert.ok(
        ['input, select, textarea', '[data-validation-field]', '[data-validation-group]'].includes(
          selector,
        ),
      )
      return selector === '[data-validation-group]' ? [] : [node]
    },
  })
  return { node, form, attributes, messages }
}

/** 实例化实际表单控制器，使其具有可控制的草稿和组生命周期 */
function validationFixture(field, valid = true) {
  const control = controlFixture(field, valid)
  const draft = vue.ref('submitted')
  const opened = []
  const providers = new Map()
  const globals = {
    ...vue,
    ...errors,
    /** 提供稳定的字段描述标识符 */
    useId: () => 'fixture',
    /** 存储嵌套编辑器注册功能 */
    provide: (key, value) => providers.set(key, value),
    /** 解决包含表单的注册功能 */
    inject: (key) => providers.get(key),
    /** 为测试接口格式化有限制的公共错误 */
    apiErrorMessage: (error) => error.publicMessage || errors.interfaceErrorMessage(error),
  }

  const source = loadSource(
    'layers/ui/app/composables/useConfigurationValidation.ts',
    globals,
    undefined,
    false,
    { '../utils/configurationFields': fields },
  )

  const scope = vue.effectScope()
  const validation = scope.run(() =>
    source.useConfigurationValidation(
      () => draft.value,
      (field) => opened.push(field),
    ),
  )
  validation.form.value = control.form
  return { ...control, source, scope, validation, draft, opened }
}

/** 从公共 SDK 创建一个类型化的服务器拒绝 */
function rejectedField(field) {
  return new ApiError(ErrApiRejected, {
    status: 400,
    code: 400,
    errorKey: 'field_validation',
    validation: { field },
    publicMessage: 'Check the selected field <script>',
  })
}

test('invalid hidden controls reveal their section and prevent submission before native focus', async () => {
  const fixture = validationFixture('access_token_seconds', false)
  let requests = 0
  await assert.rejects(
    fixture.validation.execute(async () => {
      requests++
    }),
    errors.ErrConfigurationInvalid,
  )
  assert.equal(requests, 0)
  assert.deepEqual(fixture.opened, ['access_token_seconds'])
  assert.equal(fixture.node.focused, 1)
  assert.equal(fixture.attributes.get('aria-invalid'), 'true')
  assert.equal(
    fixture.attributes.get('aria-describedby'),
    'existing-help configuration-error-fixture',
  )
  assert.equal(fixture.messages[0].textContent, 'Choose a permitted value')

  fixture.validation.clear()
  assert.equal(fixture.attributes.get('aria-describedby'), 'existing-help')
  assert.equal(fixture.attributes.has('aria-invalid'), false)
  assert.equal(fixture.messages[0].removed, true)
  fixture.scope.stop()
})

test('typed failures reveal the owning template language and preserve error identity', async () => {
  const field = 'messaging.sms_templates.fr.login.parameters'
  const fixture = validationFixture(field)
  const languages = []
  fixture.scope.run(() =>
    fixture.source.useConfigurationFieldGroup(
      () => 'messaging',
      (value) => languages.push(value),
    ),
  )
  const failure = rejectedField(field)
  await assert.rejects(
    fixture.validation.execute(async () => {
      throw failure
    }),
    (error) => error === failure,
  )
  assert.deepEqual(languages, [field])
  assert.equal(fixture.node.focused, 1)
  assert.equal(fixture.messages[0].textContent, failure.publicMessage)
  assert.equal(fixture.messages[0].role, 'alert')

  fixture.scope.stop()
  assert.equal(fixture.messages[0].removed, true)
})

for (const change of ['edit', 'dispose', 'new-attempt']) {
  test(`${change} prevents a late rejection from moving focus or marking a newer draft`, async () => {
    const fixture = validationFixture('name')
    let reject
    const pending = fixture.validation.execute(
      () =>
        new Promise((_, fail) => {
          reject = fail
        }),
    )
    const checked = assert.rejects(pending, (error) => error === failure)
    const failure = rejectedField('name')
    if (change === 'edit') fixture.draft.value = 'newer unsaved input'
    if (change === 'dispose') fixture.scope.stop()
    if (change === 'new-attempt') await fixture.validation.execute(async () => {})
    reject(failure)
    await checked
    assert.equal(fixture.node.focused, 0)
    assert.equal(fixture.messages.length, 0)
    assert.deepEqual(fixture.opened, [])
    fixture.scope.stop()
  })
}

test('local mapping failures retain their stable category and point to the editable parameter map', async () => {
  const field = 'sms_templates.en.login.parameters'
  const fixture = validationFixture(field)
  const failure = errors.ErrSMSMappingInvalid.withField(field)
  await assert.rejects(
    fixture.validation.execute(async () => {
      throw failure
    }),
    (error) => error === failure,
  )
  assert.equal(failure.code, errors.ErrSMSMappingInvalid.code)
  assert.equal(fixture.node.focused, 1)
  assert.equal(fixture.messages[0].textContent, errors.interfaceErrorMessage(failure))
  fixture.scope.stop()
})

test('unknown schema paths remain summary errors without becoming selectors or marking unrelated fields', async () => {
  const fixture = validationFixture('name')
  await assert.rejects(
    fixture.validation.execute(async () => {
      throw rejectedField('unavailable.field')
    }),
  )
  assert.equal(fixture.messages.length, 0)
  assert.equal(fixture.node.focused, 0)
  fixture.scope.stop()
})

test('the application editor moves a server rejection to its security section without losing input', async () => {
  const control = controlFixture('access_token_seconds')
  const failures = []
  const drafts = loadSource('layers/ui/app/composables/useFormDraft.ts', vue)
  /** 使用类型化令牌约束拒绝合成应用变更 */
  async function rejectApplication() {
    throw rejectedField('access_token_seconds')
  }

  const forms = {
    '~/utils/applicationForm': loadSource('apps/account/app/utils/applicationForm.ts'),
  }
  const editor = 'apps/account/app/components/ApplicationEditor.vue'
  const globals = {
    ...drafts,
    /** 为测试接口格式化有限制的公共错误 */
    apiErrorMessage: (failure) => failure.publicMessage,
    /** 打开一个未选择章节的新应用 */
    useRoute: () => ({ query: {} }),
    /** 为应用目录提供测试数据 */
    useApplicationTypes: () => vue.ref([]),
    /** 为测试数据提供具体的文本内容 */
    useContentText: () => ({
      /** 选择未修改的默认作者值 */
      text: (value) => value,
    }),

    /** 评估接口词汇测试数据 */
    useTranslated: (read) => read(),
    /** 提供一个拒绝应用写操作的 SDK */
    useCeruniteAPI: () => ({ call: rejectApplication }),
    /** 在保留表单反馈状态的同时捕获操作失败 */
    useFeedback: () => ({
      busy: vue.ref(false),
      error: vue.ref(''),
      success: vue.ref(''),
      /** 捕获传播的服务器故障，作为摘要反馈层的功能 */
      async run(action) {
        try {
          await action()
        } catch (failure) {
          failures.push(failure)
        }
      },
    }),
  }
  const page = mountSetup(editor, globals, {}, forms)

  page.state.validation.form.value = control.form
  page.state.draft.value.name = 'Unchanged draft'
  page.state.draft.value.access_token_seconds = 1
  await page.state.save()

  assert.equal(page.state.selectedTab.value, 'security')
  assert.equal(page.state.draft.value.name, 'Unchanged draft')
  assert.equal(page.state.draft.value.access_token_seconds, 1)
  assert.equal(control.node.focused, 1)
  assert.equal(failures.length, 1)
  page.close()
})
