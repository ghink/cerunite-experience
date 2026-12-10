// 在加载样式和单页应用脚本之前执行，无需网络、配置数据或服务端渲染
// 首次绘制页面时即应用访问者选择的外观
;(function () {
  var mode = 'system'
  try {
    var stored = localStorage.getItem('cerunite.theme')
    if (stored === 'light' || stored === 'dark') mode = stored
  } catch (_) {
    // 阻止的存储会保留浏览器的外观偏好设置
  }
  var dark =
    mode === 'dark' || (mode === 'system' && matchMedia('(prefers-color-scheme: dark)').matches)
  var root = document.documentElement
  root.dataset.theme = dark ? 'cerunite-dark' : 'cerunite'
  root.dataset.themeMode = mode
  root.style.colorScheme = dark ? 'dark' : 'light'
})()
