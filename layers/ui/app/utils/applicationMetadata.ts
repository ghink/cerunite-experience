import type { JSONValue } from '@cerunite/sdk/api'

/** 描述了一个应用元数据文档所声明的用于展示的内容 */
export interface MetadataPresentation {
  /** 为应用命名 */
  name: string
  /** 列出应用可以请求的权限范围 */
  scopes: string[]
  /** 列出已注册的授权回调 */
  redirects: string[]
}

/** 列出元数据成员的文本条目，并忽略另一个形状的成员 */
function textEntries(value: JSONValue | undefined) {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === 'string')
    : []
}

/** 读取元数据文档声明的名称、作用域和回调 */
export function metadataPresentation(metadata: Record<string, JSONValue>): MetadataPresentation {
  const name = metadata.client_name
  return {
    name: typeof name === 'string' ? name : '',
    scopes: textEntries(metadata.scopes),
    redirects: textEntries(metadata.redirect_uris),
  }
}
