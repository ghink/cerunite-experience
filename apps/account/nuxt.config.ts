import { staticAccountRoutes } from '../../scripts/static-routes.mjs'

/** 配置静态应用及其预渲染的路由 */
export default defineNuxtConfig({
  extends: ['../../layers/ui'],
  ssr: false,
  buildDir: '.nuxt',
  nitro: {
    preset: 'static',
  },
  prerender: { routes: staticAccountRoutes() },
})
