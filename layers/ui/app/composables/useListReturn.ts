/** 记住列表最后一次显示时的地址，以便从该列表的记录中返回 */
export function useListReturn(list: string): {
  address: Ref<string>
  remember: (location: string) => void
} {
  const address = useState(`list-return:${list}`, () => list)

  /** 记录当前显示列表的地址 */
  function remember(location: string) {
    const [path] = location.split(/[?#]/, 1)
    if (path === list || path === `${list}/`) address.value = location
  }

  return { address, remember }
}
