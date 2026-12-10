/** 在测试对数据进行处理之前，需要提供一个测试数据值 */
export function required<T>(value: T | null | undefined): T {
  if (value === undefined || value === null) throw new Error('Expected the fixture value to exist')
  return value
}
