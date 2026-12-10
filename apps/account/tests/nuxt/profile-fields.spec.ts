import { required } from './support/assertions'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { expect, it } from 'vitest'
import ProfileFields from '../../../../layers/ui/app/components/ProfileFields.vue'
import { useLocale } from '../../../../layers/ui/app/composables/useLocale'
import type { MessageKey } from '../../../../layers/ui/app/i18n/runtime'

/** 挂载真实的个人资料字段，并将每个输出的模型作为其父对象进行应用 */
async function mountFields(initial: Record<string, unknown>) {
  const view = await mountSuspended(ProfileFields, {
    props: { modelValue: initial, includeLanguage: true },
  })
  const { t } = useLocale()

  /** 通过可见的字段标签找到输入项 */
  function field(key: MessageKey) {
    const label = view.findAll('label').find((entry) => entry.text().startsWith(t(key)))
    return required(label).get('input')
  }

  /** 编辑一个字段并返回修改后的个人资料 */
  async function edit(key: MessageKey, value: string) {
    await field(key).setValue(value)
    const model = required(
      required(view.emitted<[Record<string, unknown>]>('update:modelValue')).at(-1),
    )[0]
    await view.setProps({ modelValue: model })
    return model
  }
  return { view, field, edit, t }
}

it('marks fields above 1,024 UTF-8 bytes and clears the error at the limit', async () => {
  const { view, field, edit, t } = await mountFields({})
  for (const key of ['ui.given_name', 'ui.street_address'] as const) {
    await edit(key, '界'.repeat(400))
    const message = t('ui.profile_byte_limit')
    expect(field(key).element.validationMessage).toBe(message)
    expect(field(key).element.closest('label')?.textContent).toContain(message)
    await edit(key, '界'.repeat(341) + 'x')
    expect(field(key).element.validationMessage).toBe('')
    expect(view.text()).not.toContain(message)
  }
})

it('edits or removes names and notification language while retaining unrelated data', async () => {
  const original = {
    name: 'Existing',
    locale: 'fr',
    given_name: 'Before',
    address: { country: 'CN' },
    extra: { keep: true },
  }
  const { edit } = await mountFields(original)
  expect(await edit('ui.given_name', 'After')).toEqual({ ...original, given_name: 'After' })
  const { given_name: _removed, ...remaining } = original
  expect(await edit('ui.given_name', '')).toEqual(remaining)
  for (const locale of ['en', 'ja'])
    expect(await edit('ui.notification_language', locale)).toEqual({ ...remaining, locale })
  const { locale: _locale, ...withoutLocale } = remaining
  expect(await edit('ui.notification_language', '')).toEqual(withoutLocale)
  expect(original.given_name).toBe('Before')
})

it('keeps neighbouring address fields and removes the final empty address', async () => {
  const original = { locale: 'en', address: { country: 'CN', locality: 'Before', extra: 'keep' } }
  const { view, edit } = await mountFields(original)
  expect(await edit('ui.city', 'After')).toEqual({
    ...original,
    address: { ...original.address, locality: 'After' },
  })
  expect(await edit('ui.city', '')).toEqual({
    locale: 'en',
    address: { country: 'CN', extra: 'keep' },
  })
  await view.setProps({ modelValue: { locale: 'en', address: { country: 'CN' } } })
  expect(await edit('ui.country_or_region', '')).toEqual({ locale: 'en' })
  expect(original.address.locality).toBe('Before')
})
