/** 记录以最新已保存设置为基础的草稿 */
export interface RebasedDraft<T> {
  /** 保留更新后的字段值，应用了修改的草案字段 */
  merged: T
  /** 修改字段的名称 */
  kept: string[]
  /** 更新后的字段名称也会发生变化 */
  contested: string[]
}

/** 选择表单如何合并嵌套对象值 */
interface MergeOptions {
  /** 通过键合并独立的对象属性 */
  nested?: boolean
  /** 当两个编辑器都将其替换时，将显式的 JSON null 视为一个值 */
  preserveNull?: boolean
}

/** 以可序列化形式快照的形式识别一个字典 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** 比较表单值，不考虑字典的插入顺序 */
export function sameDraftValue(left: unknown, right: unknown): boolean {
  if (left === right) return true
  if (Array.isArray(left) && Array.isArray(right))
    return (
      left.length === right.length &&
      left.every((item, index) => sameDraftValue(item, right[index]))
    )

  // 对象按字段名递归比较，数组则保留顺序，便于识别草稿中真正变化的值
  if (!isRecord(left) || !isRecord(right)) return false
  return (
    Object.keys(left).length === Object.keys(right).length &&
    Object.keys(left).every(
      (key) => Object.hasOwn(right, key) && sameDraftValue(left[key], right[key]),
    )
  )
}

/** 将更改后的字段恢复到保存的值上，并记录路径信息 */
function mergeFields(
  baseline: Record<string, unknown>,
  draft: Record<string, unknown>,
  latest: Record<string, unknown>,
  options: MergeOptions,
  prefix: string,
  kept: string[],
  contested: string[],
): Record<string, unknown> {
  const merged = new Map(Object.entries(latest))
  for (const key of new Set([...Object.keys(baseline), ...Object.keys(draft)])) {
    const original = Object.hasOwn(baseline, key) ? baseline[key] : undefined
    const mine = Object.hasOwn(draft, key) ? draft[key] : undefined
    if (sameDraftValue(mine, original)) continue
    const theirs = merged.get(key)
    const path = prefix ? `${prefix}.${key}` : key

    // 仅在两个版本都保留字典内容的情况下，合并独立编辑的条目
    const empty = original === undefined || (original === null && !options.preserveNull)
    if (options.nested && isRecord(mine) && isRecord(theirs) && (empty || isRecord(original))) {
      merged.set(key, mergeFields(original ?? {}, mine, theirs, options, path, kept, contested))
      continue
    }
    if (Object.hasOwn(draft, key)) merged.set(key, mine)
    else merged.delete(key)
    kept.push(path)

    // 只有本地和服务器都改过同一字段，而且两边的新值不同，才记为冲突
    if (!sameDraftValue(theirs, original) && !sameDraftValue(theirs, mine)) contested.push(path)
  }
  return Object.fromEntries(merged)
}

/** 将本地编辑的内容应用到更新的保存值上，可以选择通过键合并嵌套字典 */
export function rebaseDraft<Fields extends object, Saved extends Fields>(
  baseline: Fields,
  draft: Fields,
  latest: Saved,
  options: MergeOptions = {},
): RebasedDraft<Saved> {
  const kept: string[] = []
  const contested: string[] = []
  const merged = mergeFields(
    baseline as Record<string, unknown>,
    draft as Record<string, unknown>,
    latest as Record<string, unknown>,
    options,
    '',
    kept,
    contested,
  )
  return { merged: merged as Saved, kept, contested }
}
