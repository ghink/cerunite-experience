import { mountSuspended } from '@nuxt/test-utils/runtime'
import { expect, it } from 'vitest'
import type { Connector, ConnectorField } from '@cerunite/sdk/api'
import ConnectorPriorityList from '../../app/components/ConnectorPriorityList.vue'
import ConnectorFieldInput from '../../app/components/ConnectorFieldInput.vue'

it.each(['endpoint', 'captcha_id', 'host'])(
  'keeps an empty %s input empty after editing',
  async (key) => {
    const field: ConnectorField = { key, label: key, type: 'text', required: true }
    const view = await mountSuspended(ConnectorFieldInput, { props: { field, modelValue: '' } })
    const input = view.get('input')
    expect(input.element.value).toBe('')
    expect(input.element.validity.valueMissing).toBe(true)
    await view.setProps({ modelValue: 'true' })
    expect(input.element.value).toBe('true')
    await input.setValue('')
    expect(view.emitted('update:modelValue')?.at(-1)).toEqual([''])
    await view.setProps({ modelValue: '' })
    expect(input.element.value).toBe('')
  },
)

it('retains boolean and numeric values from connector fields', async () => {
  const field: ConnectorField = {
    key: 'path_style',
    label: 'Path style',
    type: 'boolean',
    required: false,
  }
  const view = await mountSuspended(ConnectorFieldInput, { props: { field, modelValue: false } })
  expect(view.get('input').element.checked).toBe(false)
  await view.get('input').setValue(true)
  expect(view.emitted('update:modelValue')?.at(-1)).toEqual([true])

  await view.setProps({ field: { ...field, key: 'port', type: 'number' }, modelValue: 587 })
  expect(view.get('input').element.value).toBe('587')
  await view.get('input').setValue('465')
  expect(view.emitted('update:modelValue')?.at(-1)).toEqual([465])
})

it('adds, reorders and removes senders without changing the order of the remaining entries', async () => {
  const choices: Connector[] = ['first', 'second', 'third'].map((id) => ({
    id,
    name: id,
    kind: 'smtp',
    capability: 'email',
    enabled: true,
    revision: 1,
    configuration: {},
    configured_secrets: [],
    created_at: '',
    updated_at: '',
  }))

  const view = await mountSuspended(ConnectorPriorityList, {
    props: {
      label: 'Email',
      field: 'message_priority.email',
      choices,
      /** 查找当前选定的邮件连接器 */
      find: (id) => choices.find((item) => item.id === id),
      modelValue: ['first', 'second'],
    },
  })

  // 添加后将第二项上移，再移除中间一项，检查其他连接器的顺序
  await view.get('select').setValue('third')
  expect(view.emitted('update:modelValue')?.at(-1)).toEqual([['first', 'second', 'third']])
  await view.setProps({ modelValue: ['first', 'second', 'third'] })
  await view.get('li:nth-child(2) button').trigger('click')
  expect(view.emitted('update:modelValue')?.at(-1)).toEqual([['second', 'first', 'third']])
  await view.setProps({ modelValue: ['second', 'first', 'third'] })
  await view.get('li:nth-child(2) button:last-child').trigger('click')
  expect(view.emitted('update:modelValue')?.at(-1)).toEqual([['second', 'third']])
})
