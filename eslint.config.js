import { readFileSync } from 'node:fs'
import js from '@eslint/js'
import { defineConfig, globalIgnores } from 'eslint/config'
import prettier from 'eslint-config-prettier'
import vue from 'eslint-plugin-vue'
import tseslint from 'typescript-eslint'
import vueParser from 'vue-eslint-parser'

const imports = readFileSync(
  new URL('./apps/account/.nuxt/types/imports.d.ts', import.meta.url),
  'utf8',
)
const globals = Object.fromEntries(
  Array.from(imports.matchAll(/^  const ([\w$]+):/gm), ([, name]) => [name, 'readonly']),
)

const parserOptions = {
  project: ['./apps/account/tsconfig.json', './tsconfig.tools.json'],
  tsconfigRootDir: import.meta.dirname,
  extraFileExtensions: ['.vue'],
}

/** 定义了账号应用及其测试的类型感知质量规则 */
export default defineConfig(
  globalIgnores(['**/.nuxt/**', '**/.output/**', '.standards/**']),
  {
    files: ['**/*.{ts,tsx,vue}'],
    extends: [
      js.configs.recommended,
      tseslint.configs.strictTypeChecked,
      tseslint.configs.stylisticTypeChecked,
    ],
    languageOptions: { globals, parserOptions },
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/explicit-module-boundary-types': 'error',
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/await-thenable': 'error',
      '@typescript-eslint/prefer-nullish-coalescing': [
        'error',
        { ignorePrimitives: { string: true }, ignoreTernaryTests: true },
      ],
      '@typescript-eslint/prefer-optional-chain': 'error',
      '@typescript-eslint/no-unnecessary-condition': [
        'error',
        { allowConstantLoopConditions: 'always' },
      ],
      '@typescript-eslint/no-unused-vars': ['error', { ignoreRestSiblings: true }],
      '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
    },
  },
  {
    files: ['**/*.vue'],
    extends: [vue.configs['flat/essential']],
    // TypeScript 在 Vue 脚本中解析类型名称和浏览器全局变量
    rules: { 'no-undef': 'off', 'vue/html-button-has-type': 'error' },
    languageOptions: {
      parser: vueParser,
      parserOptions: { ...parserOptions, parser: tseslint.parser },
    },
  },
  {
    files: ['**/pages/**/*.vue', '**/layouts/*.vue', '**/app.vue', '**/error.vue'],
    rules: { 'vue/multi-word-component-names': 'off' },
  },
  {
    // 编辑拥有一个共享的可变草稿，该草稿被传递给其配置文件控制
    files: ['**/AdminUserProfile.vue'],
    rules: { 'vue/no-mutating-props': ['error', { shallowOnly: true }] },
  },
  {
    // 这些编辑器会从可序列化的字典中移除用户选择的密钥
    files: [
      '**/settings.vue',
      '**/LocalisedTextInput.vue',
      '**/MailTemplatesEditor.vue',
      '**/ProfileFields.vue',
      '**/SmsTemplatesEditor.vue',
      '**/useRouteQuery.ts',
    ],
    rules: { '@typescript-eslint/no-dynamic-delete': 'off' },
  },
  prettier,
)
