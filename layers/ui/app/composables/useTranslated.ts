/** 在接口语言发生变化时，直接更新翻译后的数据结构 */
export function useTranslated<T extends object>(factory: () => T): T {
  const value = computed(factory)
  return new Proxy(value.value, {
    /** 验证该断言；检查是否满足条件 */
    get(_target, key) {
      return Reflect.get(value.value, key)
    },
  })
}
