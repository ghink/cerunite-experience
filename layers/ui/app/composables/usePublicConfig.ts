import type { PublicConfig } from './useApi'

/** 跟踪最后发布的配置及其正在进行的替换 */
interface ConfigurationReads {
  revision: number
  published: number
  pending?: Promise<PublicConfig> | undefined
}

const configurationReads = new WeakMap<object, ConfigurationReads>()

/** 返回当前应用的公共配置读取状态 */
function readsFor(app: object): ConfigurationReads {
  const reads = configurationReads.get(app) ?? { revision: 0, published: -1 }
  configurationReads.set(app, reads)
  return reads
}

/** 描述了 usePublicConfig 返回的状态和操作 */
interface PublicConfigState {
  data: Ref<PublicConfig | null>
  status: Ref<'error' | 'loading' | 'ready'>
  load: () => Promise<void>
  read: (refresh?: boolean) => Promise<PublicConfig>
  invalidate: () => void
}

/** 当确认其向导处于活动状态后，打开配置的 API 的安装页面 */
async function discoverInstallation(apiBase: string, status: PublicConfigState['status']) {
  try {
    const response = await fetch(new URL('/setup/status', apiBase), {
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(3000),
    })
    if (!response.ok || !response.headers.get('Content-Type')?.startsWith('application/json'))
      return
    const body: unknown = await response.json()

    if (
      body &&
      typeof body === 'object' &&
      'installation_required' in body &&
      body.installation_required === true &&
      status.value === 'error'
    ) {
      window.location.replace(new URL('/setup', apiBase))
    }
  } catch {
    // 在 API 无法访问时，保持现有的重试控制功能可用
  }
}

/** 加载经过验证的公共设置，并应用配置的品牌 */
export function usePublicConfig(): PublicConfigState {
  const app = useNuxtApp()
  const reads = readsFor(app)
  const data = useState<PublicConfig | null>('public-config', () => null)
  const status = useState<'loading' | 'ready' | 'error'>('public-config-status', () => 'loading')
  const sdk = useCeruniteAPI('account')
  const { apply } = useBranding()

  /** 重用已启动的配置或读取新副本，无需关闭应用程序 */
  async function read(refresh = false): Promise<PublicConfig> {
    // 已有读取任务时复用它，本地配置版本仍有效时直接使用缓存
    if (reads.pending) return reads.pending
    if (!refresh && data.value && reads.published === reads.revision) return data.value

    const revision = reads.revision
    const request = sdk.publicConfiguration().then(publish, decline).finally(release)
    reads.pending = request
    return request

    /** 发布经过验证的配置和品牌信息 */
    function publish(value: PublicConfig): PublicConfig | Promise<PublicConfig> {
      if (reads.revision !== revision) return read()
      apply(value)
      data.value = value
      reads.published = revision
      return value
    }

    /** 即使自己的请求失败，也能为一个过时的读取器提供当前配置 */
    function decline(failure: unknown): Promise<PublicConfig> {
      if (reads.revision !== revision) return read()
      throw failure
    }

    /** 允许后续的刷新开始自己的请求 */
    function release() {
      if (reads.pending === request) reads.pending = undefined
    }
  }

  /** 要求下一个消费者在接受的实例或连接器更改后读取设置 */
  function invalidate() {
    reads.revision++
    reads.pending = undefined
  }

  /** 加载当前公共配置 */
  async function load() {
    status.value = 'loading'
    data.value = null
    try {
      await read(true)
      status.value = 'ready'
    } catch (failure) {
      // 在配置失败后保持页面关闭
      reportInterfaceFailure(failure, 'public-configuration')
      status.value = 'error'
      if (typeof window !== 'undefined')
        await discoverInstallation(app.$config.public.apiBase, status)
    }
  }

  return { data, status, load, read, invalidate }
}
