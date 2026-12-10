/** 在没有请求数据或异常文本的情况下，报告未捕获的浏览器失败 */
export default defineNuxtPlugin((app) => {
  /** 对未捕获的错误输出固定的诊断类别 */
  function record(failure: unknown) {
    reportInterfaceFailure(failure, 'uncaught')
  }

  app.hook('vue:error', record)
  app.hook('app:error', record)
})
