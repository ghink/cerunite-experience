declare module '*.vue' {
  import type { DefineComponent } from 'vue'

  /** 为读取纯 TypeScript 的工具提供组件类型 */
  const component: DefineComponent
  /** 将组件暴露给 TypeScript 导入器 */
  export default component
}
