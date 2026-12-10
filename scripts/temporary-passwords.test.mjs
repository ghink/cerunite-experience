import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as vue from 'vue'
import { loadSource, mountSetup } from './interaction-harness.mjs'
import { settle } from './account-fixtures.mjs'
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

/** 提供可控制的网络响应等待状态 */
function pending() {
  let resolve, reject
  const promise = new Promise((yes, no) => {
    resolve = yes
    reject = no
  })
  return { promise, resolve, reject }
}

/** 在测试数据访问发生变化后允许刷新 */
async function refresh() {}

test('temporary passwords survive activation for collection and clear on acknowledgement or disposal', async () => {
  const requests = []
  const component = mountSetup(
    'apps/account/app/components/AdminTemporaryAccess.vue',
    {
      ...feedback,
      /** 评估一次翻译后的标签表 */
      useTranslated: (factory) => factory(),
      /** 提供一款 SDK，可以接受所有的访问变更 */
      useCeruniteAPI: () => ({
        /** 记录每次访问变更，并作出空响应 */
        call: async (operation, input) => {
          requests.push({ operation, input })
          return {}
        },
      }),

      window: {
        /** 接受访问变更提示 */
        confirm: () => true,
      },
    },
    { uid: 'target', eligible: true, revocable: true, totpEnabled: true, refresh },
  )

  try {
    const state = component.state
    state.password.value = 'synthetic-temporary-password'
    await state.change('temporary-password', true)
    assert.equal(state.password.value, '')
    assert.equal(state.issuedPassword.value, 'synthetic-temporary-password')
    state.clearIssued()
    assert.equal(state.issuedPassword.value, '')

    state.password.value = 'second-synthetic-password'
    await state.change('temporary-password', true)
    component.close()
    assert.equal(state.issuedPassword.value, '')
    assert.equal(state.password.value, '')
  } finally {
    component.close()
  }
})

test('a late temporary password response cannot restore a secret after leaving the page', async () => {
  const response = pending()
  let requested = false

  const component = mountSetup(
    'apps/account/app/components/AdminTemporaryAccess.vue',
    {
      ...feedback,
      /** 评估一次翻译后的标签表 */
      useTranslated: (factory) => factory(),

      /** 提供一个 SDK，其访问权限变更处于待处理状态 */
      useCeruniteAPI: () => ({
        /** 返回受控访问变更响应 */
        call: () => {
          requested = true
          return response.promise
        },
      }),
      window: {
        /** 接受访问变更提示 */
        confirm: () => true,
      },
    },
    { uid: 'target', eligible: true, revocable: true, refresh },
  )

  component.state.password.value = 'synthetic-temporary-password'
  const saving = component.state.change('temporary-password', true)
  await settle()
  assert.equal(requested, true)
  component.close()
  response.resolve({})
  await saving
  assert.equal(component.state.password.value, '')
  assert.equal(component.state.issuedPassword.value, '')
})

test('temporary access can be revoked on a disabled account but cannot be enabled', async () => {
  const calls = []
  const component = mountSetup(
    'apps/account/app/components/AdminTemporaryAccess.vue',
    {
      ...feedback,
      /** 接受请求的撤销操作 */
      useConfirmation: () => ({
        /** 确认测试数据中的撤销信息 */
        confirm: async () => true,
      }),
      /** 提供一款 SDK，用于记录每次临时访问操作 */
      useCeruniteAPI: () => ({
        /** 记录选定的 API 操作 */
        call: async (operation) => calls.push(operation),
      }),
    },
    { uid: 'disabled', eligible: false, revocable: true, totpEnabled: true, refresh },
  )

  try {
    await component.state.change('temporary-password', true)
    await component.state.change('totp-pause', true)
    await component.state.change('temporary-password', false)
    await component.state.change('totp-pause', false)
    assert.deepEqual(calls, [
      'deleteAdminUsersByUidTemporaryPassword',
      'deleteAdminUsersByUidTotpPause',
    ])
  } finally {
    component.close()
  }
})

test('a temporary access confirmation belongs to the original account', async () => {
  const confirmation = pending()
  const props = vue.reactive({ uid: 'first', eligible: true, revocable: true, refresh })

  const component = mountSetup(
    'apps/account/app/components/AdminTemporaryAccess.vue',
    {
      ...feedback,
      /** 在账号变更期间保持确认状态开放 */
      useConfirmation: () => ({
        /** 当测试数据接受确认时，能够解决相关问题 */
        confirm: () => confirmation.promise,
      }),
      /** 在确认账号后拒绝任何操作 */
      useCeruniteAPI: () => ({
        /** 如果确认信息用于另一个账号，则会导致失败 */
        call: () => assert.fail('stale confirmation reached the SDK'),
      }),
    },
    props,
  )

  try {
    const changing = component.state.change('totp-pause', true)
    props.uid = 'second'
    confirmation.resolve(true)
    await changing
    assert.equal(component.state.error.value, '')
    assert.equal(component.state.success.value, '')
  } finally {
    component.close()
  }
})
