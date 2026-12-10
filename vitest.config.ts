import { fileURLToPath } from 'node:url'
import { defineVitestConfig } from '@nuxt/test-utils/config'

/** 配置 Nuxt 环境以进行组件测试 */
export default defineVitestConfig({
  test: {
    environment: 'nuxt',
    fsModuleCache: false,
    environmentOptions: {
      nuxt: {
        rootDir: fileURLToPath(new URL('./apps/account', import.meta.url)),
        domEnvironment: 'happy-dom',
      },
    },
    include: ['apps/account/tests/nuxt/**/*.spec.ts'],
    setupFiles: ['apps/account/tests/nuxt/support/setup.ts'],
  },
})
