/** 将样式表文本拆分成顶级语句和块 */
export function topLevelRules(css) {
  const source = css.replace(/\/\*[\s\S]*?\*\//g, (comment) => ' '.repeat(comment.length))
  const rules = []
  let depth = 0
  let start = 0
  let prelude = ''

  for (let index = 0; index < source.length; index++) {
    const character = source[index]
    if (character === '{' && depth++ === 0) prelude = source.slice(start, index).trim()
    if (character === ';' && depth === 0) {
      rules.push({ prelude: source.slice(start, index).trim(), body: '' })
      start = index + 1
    }
    if (character !== '}' || --depth !== 0) continue
    rules.push({ prelude, body: source.slice(source.indexOf('{', start) + 1, index) })
    start = index + 1
  }
  return rules
}

/** 列出每个级联层外部声明的类选择器 */
export function classRulesOutsideLayers(css) {
  const found = []
  for (const { prelude, body } of topLevelRules(css)) {
    if (/^@(?:media|supports)\b/.test(prelude)) found.push(...classRulesOutsideLayers(body))
    else if (
      !prelude.startsWith('@') &&
      /\.[A-Za-z_-]/.test(prelude) &&
      !prelude.includes('[data-v-')
    )
      found.push(prelude)
  }
  return found
}

/** 按声明顺序列出一个顶层层的直接子层名称 */
export function childLayerOrder(css, parent) {
  const names = []
  /** 记录每个虚线层名称及其第一个部分 */
  function record(list) {
    for (const name of list.split(',')) {
      const first = name.trim().split('.')[0]
      if (first && !names.includes(first)) names.push(first)
    }
  }

  for (const { prelude, body } of topLevelRules(css)) {
    const nested = prelude.match(/^@layer\s+([\w.-]+)$/)?.[1]
    if (nested?.startsWith(`${parent}.`)) record(nested.slice(parent.length + 1))
    if (nested !== parent) continue
    for (const inner of topLevelRules(body)) {
      const list = inner.prelude.match(/^@layer\s+([\w.,\s-]+)$/)?.[1]
      if (list) record(list)
    }
  }
  return names
}

/** 检查选择器是否直接声明在指定层，忽略子层中的声明 */
export function declaredDirectlyInLayer(css, layer, selector) {
  return topLevelRules(css)
    .filter(({ prelude }) => prelude === `@layer ${layer}`)
    .some(({ body }) => topLevelRules(body).some(({ prelude }) => prelude === selector))
}
