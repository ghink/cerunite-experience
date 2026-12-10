/** 从地址中读取指定的文本值，并写入回，不会记录历史记录 */
export function useRouteQuery<Key extends string>(
  defaults: Record<Key, string>,
): { read: () => Record<Key, string>; write: (values: Record<Key, string>) => Promise<void> } {
  const route = useRoute()
  const keys = Object.keys(defaults) as Key[]

  /** 读取地址中的每个值，并使用地址中缺少的值的默认值 */
  function read() {
    const values = { ...defaults }
    for (const key of keys) {
      const value = route.query[key]
      if (typeof value === 'string') values[key] = value
    }
    return values
  }

  /** 将那些与默认值不同的值写入，并保留地址中的其他所有条目 */
  async function write(values: Record<Key, string>) {
    const current = read()
    if (keys.every((key) => current[key] === values[key])) return
    const query = { ...route.query }
    for (const key of keys) {
      if (values[key] === defaults[key]) delete query[key]
      else query[key] = values[key]
    }
    await navigateTo({ path: route.path, query, hash: route.hash }, { replace: true })
  }

  return { read, write }
}
