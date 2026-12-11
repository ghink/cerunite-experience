import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createRequire } from 'node:module'
import * as vue from 'vue'
import { loadSource, mountSetup } from './interaction-harness.mjs'

const require = createRequire(import.meta.url)
const ui = loadSource('layers/ui/app/composables/useInterfaceErrors.ts', {
  /** 提供共享故障的未翻译接口语言 */
  useLocale: () => ({
    /** 保留共享的失败翻译关键 */
    t: (value) => value,
  }),
})
const application = {}
const accountUser = vue.ref({ uid: 'current-account' })
const reauthentication = loadSource('layers/ui/app/composables/useReauthentication.ts', {
  ...vue,
  /** 提供拥有共享验证状态的应用程序 */
  useNuxtApp: () => application,
  /** 提供路由作为共享验证上下文 */
  useRoute: () => ({ path: '/profile' }),
  /** 提供可修改的已登录账号 */
  useState: () => accountUser,
})
const feedback = loadSource(
  'layers/ui/app/composables/useFeedback.ts',
  {
    ...vue,
    ...ui,
    ...reauthentication,
    /** 提供反馈的未翻译接口语言 */
    useLocale: () => ({
      /** 保留反馈翻译键 */
      t: (value) => value,
    }),
    /** 显示接口故障并隐藏意外的故障细节 */
    apiErrorMessage: (error) =>
      error instanceof ui.InterfaceError ? ui.interfaceErrorMessage(error) : 'unexpected failure',
  },
  ['useFeedback'],
)
const drafts = loadSource('layers/ui/app/composables/useFormDraft.ts', vue)

/** 提供可控制的网络响应等待状态 */
function pending() {
  let resolve, reject
  const promise = new Promise((yes, no) => {
    resolve = yes
    reject = no
  })
  return { promise, resolve, reject }
}

/** 为独立编辑的策略部分提供完整的设置 */
function settingsFixture(revision) {
  const purposes = ['register', 'login', 'reset', 'contact', 'security']
  return {
    revision,
    brand_name: 'Saved brand',
    brand_name_i18n: {},
    brand_tagline_i18n: {},
    block_words: [],
    allowed_email_domains: [],
    blocked_email_domains: [],
    default_locale: 'en',
    message_routes: { email: {}, sms: {} },
    message_priority: { email: [], sms: [] },
    code_mail_templates: { en: { subject: 'Saved subject', body: '{{code}}' } },

    sms_templates: {
      en: Object.fromEntries(
        purposes.map((purpose) => [
          purpose,
          {
            template_id: '',
            sign_name: '',
            parameters: {},
            parameter_order: [],
          },
        ]),
      ),
    },
    security_notifications: false,
    security_notifications_sms: false,
  }
}

test('both settings editors preserve conflicting drafts and save only against the explicitly loaded revision', async () => {
  const { ApiError, ErrApiRejected } = require('@cerunite/sdk/api')
  const imports = {
    '~/utils/messageSettings': loadSource('apps/account/app/utils/messageSettings.ts'),
  }

  for (const page of ['settings', 'messaging']) {
    const calls = []
    let currentRevision = 7,
      conflict = true,
      confirmReload = false
    const component = mountSetup(
      `apps/account/app/pages/admin/${page}.vue`,
      {
        ...feedback,
        ...drafts,
        ...ui,

        /** 提供无查询的设置路由 */
        useRoute: () => ({ query: {} }),
        /** 评估一次翻译后的标签表 */
        useTranslated: (factory) => factory(),
        /** 提供品牌服务，其更新会被丢弃 */
        useBranding: () => ({
          /** 忽略已保存的品牌 */
          apply: () => {},
        }),
        window: {
          /** 响应重新加载提示，使用当前的测试数据决策 */
          confirm: () => confirmReload,
        },

        /** 提供了一个设置 SDK，可以报告修订冲突 */
        useCeruniteAPI: () => ({
          /** 记录每次设置调用，并在接受的保存中推进版本 */
          call: async (operation, input) => {
            const path = '/admin/settings'
            const options =
              operation === 'patchAdminSettings' ? { method: 'PATCH', ...input } : undefined
            calls.push({ path, options: options ? JSON.parse(JSON.stringify(options)) : undefined })

            if (options?.method === 'PATCH') {
              if (conflict)
                throw new ApiError(ErrApiRejected, {
                  status: 409,
                  errorKey: 'settings_changed',
                })
              currentRevision++
            }
            return settingsFixture(currentRevision)
          },
        }),
      },
      {},
      imports,
    )

    try {
      // 拒绝针对在服务器上已发生变化的修订版本进行保存
      const state = component.state
      await state.load()
      if (page === 'settings') {
        state.settings.value.brand_name = 'Unsaved brand'
        state.words.value = 'unsaved-word'
      } else {
        state.settings.value.code_mail_templates.en.subject = 'Unsaved subject'
        state.smsMappings.value['en.login'] = '{"code":"{{code}}"}'
      }
      await state.save()
      assert.equal(calls[1].options.body.expected_revision, 7)
      assert.equal('revision' in calls[1].options.body, false)
      assert.equal(calls.length, 2)
      assert.equal(state.revision.value, 7)
      assert.ok(state.error.value)

      if (page === 'settings') {
        assert.equal(state.settings.value.brand_name, 'Unsaved brand')
        assert.equal(state.words.value, 'unsaved-word')
      } else {
        assert.equal(state.settings.value.code_mail_templates.en.subject, 'Unsaved subject')
        assert.equal(state.smsMappings.value['en.login'], '{"code":"{{code}}"}')
      }

      // 在确认重新加载之前，保留该草稿
      currentRevision = 8
      await state.reload()
      assert.equal(calls.length, 2)
      assert.equal(state.revision.value, 7)
      confirmReload = true
      await state.reload()
      assert.equal(state.revision.value, 8)
      if (page === 'settings') assert.equal(state.settings.value.brand_name, 'Saved brand')
      else assert.equal(state.settings.value.code_mail_templates.en.subject, 'Saved subject')

      // 保存显式加载的修订版本
      conflict = false
      await state.save()
      assert.equal(calls[3].options.body.expected_revision, 8)
      assert.equal(state.revision.value, 9)
    } finally {
      component.close()
    }
  }
})

test('settings saves retain later input and advance only the submitted revision', async () => {
  const imports = {
    '~/utils/messageSettings': loadSource('apps/account/app/utils/messageSettings.ts'),
  }

  for (const page of ['settings', 'messaging']) {
    let server = settingsFixture(7)
    const mutations = []
    const component = mountSetup(
      `apps/account/app/pages/admin/${page}.vue`,
      {
        ...feedback,
        ...ui,
        ...drafts,
        /** 提供无查询的设置路由 */
        useRoute: () => ({ query: {} }),
        /** 评估一次翻译后的标签表 */
        useTranslated: (factory) => factory(),
        /** 提供品牌服务，其更新会被丢弃 */
        useBranding: () => ({
          /** 忽略已保存的品牌 */
          apply: () => {},
        }),

        /** 提供了一个设置 SDK，其保存功能可按需完成 */
        useCeruniteAPI: () => ({
          /** 读取服务器设置或保存状态，直到测试数据释放为止 */
          call: async (operation, input) => {
            if (operation === 'getAdminSettings') return structuredClone(server)
            const task = pending()
            const body = structuredClone(input.body)
            mutations.push({ ...task, body })
            await task.promise
            server = { ...server, ...body, revision: server.revision + 1 }
            return structuredClone(server)
          },
        }),
      },
      {},
      imports,
    )

    try {
      // 在后续编辑后完成首次保存
      const state = component.state
      await state.load()
      if (page === 'settings') state.settings.value.brand_name = 'Submitted brand'
      else state.smsMappings.value['en.login'] = '{"code":"{{code}}"}'
      const first = state.save()
      if (page === 'settings') state.settings.value.brand_name = 'Later brand'
      else state.smsMappings.value['en.login'] = '{"code":"{{code}}","name":"{{brand}}"}'
      mutations[0].resolve()
      await first
      assert.equal(state.revision.value, 8)
      assert.equal(state.formDraft.dirty.value, true)
      if (page === 'settings') assert.equal(state.settings.value.brand_name, 'Later brand')
      else
        assert.equal(state.smsMappings.value['en.login'], '{"code":"{{code}}","name":"{{brand}}"}')

      // 保存后续编辑的内容，以对比高级修订版本
      const second = state.save()
      assert.equal(mutations[1].body.expected_revision, 8)
      if (page === 'settings') assert.equal(mutations[1].body.brand_name, 'Later brand')
      else
        assert.deepEqual(mutations[1].body.sms_templates.en.login.parameters, {
          code: '{{code}}',
          name: '{{brand}}',
        })
      mutations[1].resolve()
      await second
      assert.equal(state.revision.value, 9)
      assert.equal(state.formDraft.dirty.value, false)
    } finally {
      component.close()
    }
  }
})

test('settings authentication recovery retains drafts and does not advance the revision before saving', async () => {
  const { ApiError, ErrApiRejected } = require('@cerunite/sdk/api')
  const verification = reauthentication.useReauthentication()

  for (const page of ['settings', 'messaging']) {
    const mutations = []
    const component = mountSetup(
      `apps/account/app/pages/admin/${page}.vue`,
      {
        ...feedback,
        ...ui,
        ...drafts,
        /** 提供无查询的设置路由 */
        useRoute: () => ({ query: {} }),
        /** 评估一次翻译后的标签表 */
        useTranslated: (factory) => factory(),
        /** 提供品牌服务，其更新会被丢弃 */
        useBranding: () => ({
          /** 忽略已保存的品牌 */
          apply: () => {},
        }),

        /** 提供了一个设置 SDK，该 SDK 在首次保存时需要验证 */
        useCeruniteAPI: () => ({
          /** 阅读第七版，仅接受第二次记录的保存内容 */
          call: async (operation, input) => {
            if (operation === 'getAdminSettings') return settingsFixture(7)
            mutations.push(structuredClone(input.body))
            if (mutations.length === 1)
              throw new ApiError(ErrApiRejected, {
                status: 403,
                errorKey: 'reauthentication_required',
              })
            return { ...settingsFixture(8), ...input.body }
          },
        }),
      },
      {},
      { '~/utils/messageSettings': loadSource('apps/account/app/utils/messageSettings.ts') },
    )

    try {
      // 通过验证要求中断保存过程
      const state = component.state
      await state.load()
      if (page === 'settings') state.settings.value.brand_name = 'Uninterrupted draft'
      else state.settings.value.code_mail_templates.en.subject = 'Uninterrupted draft'
      await state.save()
      assert.equal(state.revision.value, 7)
      assert.equal(state.formDraft.dirty.value, true)
      assert.equal(mutations.length, 1)

      // 在验证后明确继续保存
      verification.verified(verification.pending.value)
      assert.equal(mutations.length, 1)
      await verification.resume()
      assert.equal(mutations[1].expected_revision, 7)
      assert.equal(state.revision.value, 8)
      assert.equal(state.formDraft.dirty.value, false)
      if (page === 'settings') assert.equal(state.settings.value.brand_name, 'Uninterrupted draft')
      else assert.equal(state.settings.value.code_mail_templates.en.subject, 'Uninterrupted draft')
    } finally {
      verification.clear()
      component.close()
    }
  }
})
