/** 在地址的命名条目中保留页面选定部分 */
export function useRouteTab<Tab extends string>(
  tabs: readonly Tab[],
  fallback: Tab,
  name = 'tab',
): Ref<Tab> {
  const address = useRouteQuery({ [name]: fallback })

  /** 读取地址名称的部分，或者当没有名称时读取第一个部分 */
  function addressed() {
    const tab = address.read()[name]
    return tabs.includes(tab as Tab) ? (tab as Tab) : fallback
  }

  const selected = ref(addressed()) as Ref<Tab>
  let writes = 0

  /** 将一段数据写入指定地址，然后在写入过程中选择的一段数据也一并写入 */
  async function publish(tab: Tab) {
    writes++
    try {
      await address.write({ [name]: tab })
    } finally {
      writes--

      // 被拒绝的书写不会被重复，因为只会再次写入更新的内容
      const superseded = tab !== selected.value && addressed() !== selected.value
      if (!writes && superseded) void publish(selected.value)
    }
  }

  watch(selected, (tab) => void publish(tab))
  watch(
    () => address.read()[name],
    () => {
      // 一个地址在追赶之前的选择，并不会取消之后的选择
      if (!writes) selected.value = addressed()
    },
  )
  return selected
}
