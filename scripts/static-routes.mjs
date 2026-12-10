import { readdirSync } from 'node:fs'

/** 从 Nuxt 的页面树中推导出固定的账号路由 */
export function staticAccountRoutes(
  directory = new URL('../apps/account/app/pages/', import.meta.url),
) {
  /** 收集一个目录的固定页面，并递归访问固定的子路径 */
  function collect(folder, segments) {
    const result = []
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      if (entry.name.includes('[')) continue
      if (entry.isDirectory()) {
        result.push(...collect(new URL(`${entry.name}/`, folder), [...segments, entry.name]))
      } else if (entry.isFile() && entry.name.endsWith('.vue')) {
        const name = entry.name.slice(0, -4)
        const parts = name === 'index' ? segments : [...segments, name]
        result.push('/' + parts.join('/'))
      }
    }
    return result
  }

  return collect(directory, []).sort()
}
