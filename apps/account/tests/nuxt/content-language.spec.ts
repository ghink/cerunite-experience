import { mountSuspended } from '@nuxt/test-utils/runtime'
import { expect, it } from 'vitest'
import ContentLanguageSelect from '../../../../layers/ui/app/components/ContentLanguageSelect.vue'

it('applies the translation limit to both the button and Enter', async () => {
  const languages = Array.from({ length: 49 }, (_, i) => `en-x-l${i}`)
  const view = await mountSuspended(ContentLanguageSelect, {
    props: { locales: ['default', ...languages], modelValue: 'default' },
  })
  const input = view.get('input')
  const button = view.get('button')
  await input.setValue('fr')
  expect(button.element.disabled).toBe(false)
  await button.trigger('click')
  expect(view.emitted('add')).toEqual([['fr']])

  await view.setProps({ locales: ['default', ...languages, 'fr'] })
  await input.setValue('de')
  expect(button.element.disabled).toBe(true)
  await input.trigger('keydown.enter')
  expect(view.emitted('add')).toHaveLength(1)
  expect(view.get('[role="alert"]').text()).toContain('50')

  await input.setValue('FR')
  expect(button.element.disabled).toBe(false)
  await input.trigger('keydown.enter')
  expect(view.emitted('update:modelValue')?.at(-1)).toEqual(['fr'])
  expect(view.emitted('add')).toHaveLength(1)
})
