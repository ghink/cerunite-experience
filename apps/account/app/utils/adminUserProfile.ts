import type { AdminUserDetail, JSONValue } from '@cerunite/sdk/api'

/** 保存托管账号的存储个人资料，格式为服务器所接受的格式 */
export interface AdminUserProfileFields {
  /** 持有显示名称 */
  display_name: string
  /** 保存登录用户名 */
  username: string
  /** 持有电子邮件地址 */
  email: string
  /** 持有电话号码 */
  phone: string
  /** 持有标准声明 */
  profile: Record<string, JSONValue>
  /** 保存仅供管理员查看的数据 */
  custom_data: Record<string, JSONValue>
}

/** 保存托管账号的个人资料，以编辑者展示的形式呈现 */
export interface AdminUserProfileDraft extends Omit<AdminUserProfileFields, 'custom_data'> {
  /** 保存了经过编辑的管理员数据，以 JSON 文本形式呈现 */
  custom: string
  /** 记录管理员已验证的更改联系信息 */
  contacts_verified: boolean
}

/** 选择账号存储的个人资料字段 */
export function storedProfileFields(detail: AdminUserDetail): AdminUserProfileFields {
  const user = detail.user
  return {
    display_name: user.display_name || '',
    username: user.username || '',
    email: user.email || '',
    phone: user.phone || '',
    profile: { ...user.profile } as Record<string, JSONValue>,
    custom_data: { ...detail.custom_data },
  }
}

/** 将本地账号字段和嵌套的个人资料编辑信息带到新读取的修订版本中 */
export function rebaseProfileFields(
  baseline: AdminUserProfileFields,
  draft: AdminUserProfileFields,
  stored: AdminUserProfileFields,
): RebasedDraft<AdminUserProfileFields> {
  return rebaseDraft(baseline, draft, stored, { nested: true, preserveNull: true })
}

/** 返回尚未被读取的账号的个人资料字段 */
export function profileDraftFields(): AdminUserProfileFields {
  return { display_name: '', username: '', email: '', phone: '', profile: {}, custom_data: {} }
}

/** 构建存储的个人资料字段的可编辑草稿 */
export function profileDraft(fields = profileDraftFields()): AdminUserProfileDraft {
  const { custom_data: custom, ...standard } = fields
  return {
    ...standard,
    profile: JSON.parse(JSON.stringify(standard.profile)) as typeof standard.profile,
    custom: JSON.stringify(custom, null, 2),
    contacts_verified: false,
  }
}

/** 该功能用于检查管理员提交的数据是否符合规定的个人资料字段要求，并拒绝非 JSON 格式的数据 */
export function draftProfileFields(draft: AdminUserProfileDraft): AdminUserProfileFields {
  let data: unknown
  try {
    data = JSON.parse(draft.custom)
  } catch (cause) {
    throw ErrCustomDataInvalidJSON.withCause(cause)
  }
  if (!data || Array.isArray(data) || typeof data !== 'object') throw ErrCustomDataInvalidObject

  const { custom: _custom, contacts_verified: _verified, ...standard } = draft
  return { ...standard, custom_data: data as Record<string, JSONValue> }
}
