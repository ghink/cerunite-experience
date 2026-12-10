import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { ApiError, ErrApiRejected } = require('@cerunite/sdk/api')

export { ApiError }

/** 构建具有给定状态和响应元数据的 API 拒绝 */
export function rejection(status, context = {}) {
  return new ApiError(ErrApiRejected, { status, ...context })
}

/** 构建会话已结束的受保护调用的拒绝操作 */
export function sessionEnded() {
  return rejection(401, { errorKey: 'authentication_required', publicMessage: 'Sign in first' })
}

/** 构建需要最新身份验证的调用拒绝 */
export function renewalRequired() {
  return rejection(403, { errorKey: 'reauthentication_required', publicMessage: 'Verify again' })
}
