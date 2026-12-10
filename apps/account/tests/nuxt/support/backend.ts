import { required } from './assertions'
import routes from '../../../../../../cerunite-sdk-ts/api-routes.json'
import shapes from '../../../../../../cerunite-sdk-ts/api-shapes.json'
import { mismatches } from '../../../../../../cerunite-sdk-ts/test/helpers/shape.mjs'
import { publicConfig, session } from './records'

/** 向后端发送的一个请求 */
export interface SentRequest {
  /** 命名 HTTP 方法 */
  method: string
  /** 包含浏览器 API 前缀下的路径 */
  path: string
  /** 持有查询参数 */
  query: Record<string, string>
  /** 保存解码后的 JSON 数据体（如有） */
  body: unknown
}

/** 响应数据，或者根据请求进行计算 */
type Answer = object | string | number | boolean | null | ((request: SentRequest) => unknown)

/** 描述了后端如何响应一个操作 */
interface Reply {
  status: number
  code?: string
  answer?: Answer
}

const prefix = '/api/v1'
const catalogue = Object.entries(routes as Record<string, { method: string; path: string }>).map(
  ([name, route]) => ({
    name,
    method: route.method,
    pattern: new RegExp(`^${route.path.replace(/:[A-Za-z]+/g, '[^/]+')}$`),
  }),
)

/** 将已编目的操作命名为请求所针对的操作 */
function operationOf(request: SentRequest) {
  const found = catalogue.find(
    (entry) => entry.method === request.method && entry.pattern.test(request.path),
  )
  return found?.name
}

/** 代表网络边界的后端，因此 SDK 及其封装处理保持真实状态 */
class Backend {
  /** 列出自上次重置以来收到的请求，按时间顺序从最早到最晚排列 */
  requests: SentRequest[] = []
  private replies = new Map<string, Reply[]>()

  /** 响应每个后续的操作请求并提供数据 */
  answer(operation: string, answer: Answer) {
    this.replies.set(operation, [{ status: 200, answer }])
  }

  /** 依次响应操作的后续请求，并在最后重复之前的响应 */
  sequence(operation: string, ...replies: Reply[]) {
    this.replies.set(operation, replies)
  }

  /** 拒绝所有带有特定状态和稳定故障代码的后续操作请求 */
  refuse(operation: string, status: number, code: string) {
    this.replies.set(operation, [{ status, code }])
  }

  /** 忘记记录的请求和所有回复，只记住应用程序启动时的公共配置 */
  reset() {
    this.requests = []
    this.replies.clear()
    this.answer('GET /public/config', publicConfig())
  }

  /** 对于已登录的管理员，该功能可以读取两个受众的会话信息，从而让控制台路由能够开放 */
  signInAdministrator() {
    this.answer('GET /auth/session', session('account'))
    this.answer('GET /admin-auth/session', session('admin'))
  }

  /** 列出某个操作的已记录请求 */
  sent(operation: string) {
    return this.requests.filter((request) => `${request.method} ${request.path}` === operation)
  }

  /** 接收网络发起的请求，并像后端那样进行响应 */
  async receive(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    const address = new URL(input instanceof Request ? input.url : String(input))
    const text = typeof init?.body === 'string' ? init.body : ''
    const request: SentRequest = {
      method: (init?.method ?? 'GET').toUpperCase(),
      path: address.pathname.slice(prefix.length),
      query: Object.fromEntries(address.searchParams),
      body: text ? JSON.parse(text) : undefined,
    }
    this.requests.push(request)
    const queue = this.replies.get(`${request.method} ${request.path}`)

    // 请求无测试，预期会因无法到达的后端而失败
    if (!queue) throw new TypeError(`no reply for ${request.method} ${request.path}`)
    const reply = queue.length > 1 ? required(queue.shift()) : required(queue[0])
    return envelope(reply, request)
  }
}

/** 拒绝那些其操作契约未声明的响应数据，这将是对虚构后端的测试 */
function requireDeclared(request: SentRequest, data: unknown) {
  const operation = operationOf(request)
  if (!operation)
    throw new TypeError(`${request.method} ${request.path} is no catalogued operation`)
  const declared = (shapes.responses as Record<string, unknown>)[operation]
  const differences: unknown = mismatches(data, declared, operation, shapes.models)
  if (
    !Array.isArray(differences) ||
    !differences.every((value: unknown): value is string => typeof value === 'string')
  )
    throw new TypeError('Invalid contract diagnostics')
  if (differences.length)
    throw new TypeError(`fixture differs from the contract: ${differences.join('; ')}`)
}

/** 将回复格式化为后端发送的 JSON 格式 */
async function envelope(reply: Reply, request: SentRequest) {
  const answer = reply.answer
  const data: unknown = await (typeof answer === 'function'
    ? (answer as (request: SentRequest) => unknown)(request)
    : answer)
  const failed = reply.status !== 200
  if (!failed) requireDeclared(request, data ?? null)
  const body = failed
    ? { code: reply.status, msg: reply.code, error_code: reply.code, data: null }
    : { code: 200, msg: 'ok', data: data ?? null }
  return new Response(JSON.stringify(body), {
    status: reply.status,
    headers: { 'Content-Type': 'application/json' },
  })
}

const shared = globalThis as { ceruniteFakeBackend?: Backend }

/** 存储已挂载应用的后端与每个模块进行通信时的回复和请求，每个模块都导入它 */
export const backend = (shared.ceruniteFakeBackend ??= new Backend())

backend.reset()
