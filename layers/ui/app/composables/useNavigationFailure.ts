// cspell:ignore Normalized
import type { RouteLocationNormalized } from 'vue-router'

/** NavigationFailure 记录未能完成会话检查的目标页面 */
export interface NavigationFailure {
  /** 解释接口语言中的故障 */
  message: string
  /** 标识无法打开的目标目的地 */
  target: string
  /** 检查屏幕上是否还有未检查的页面 */
  blocking: boolean
}

/** NavigationLocation 标识导航的一个终点 */
type NavigationLocation = Pick<RouteLocationNormalized, 'fullPath'>

/** 描述了 useNavigationFailure 返回的状态和操作信息 */
interface NavigationFailureState {
  failure: Ref<NavigationFailure | null>
  clear: () => void
  report: (error: unknown, to: NavigationLocation, from: NavigationLocation) => boolean
  guard: <T>(
    to: NavigationLocation,
    from: NavigationLocation,
    check: () => Promise<T>,
  ) => Promise<boolean | T | undefined>
}

/** 将会话检查失败的情况在中间件中转化为可恢复的接口状态 */
export function useNavigationFailure(): NavigationFailureState {
  const failure = useState<NavigationFailure | null>('navigation-failure', () => null)
  const application = useNuxtApp()

  /** 忘记记录的失败 */
  function clear() {
    failure.value = null
  }

  /** 报告导航是否从通过自身验证的页面开始 */
  function checkedOrigin(from: NavigationLocation) {
    const blocked = failure.value?.blocking === true && failure.value.target === from.fullPath
    return !application.isHydrating && !blocked
  }

  /** 记录失败的验证，并报告页面是否仍显示在屏幕上 */
  function report(error: unknown, to: NavigationLocation, from: NavigationLocation) {
    const { t } = useLocale()
    const message =
      error instanceof Error ? apiErrorMessage(error) : t('ui.action_failed_try_again')

    // 仍有可用的来源页面时，在原页提示并中止跳转，首次打开就失败则显示阻断状态
    const blocking = !checkedOrigin(from)

    failure.value = { message, target: to.fullPath, blocking }
    if (!blocking)
      useToasts().show('error', `${t('ui.that_page_cannot_be_opened_right_now')}\n${message}`)
    return !blocking
  }

  /** 执行会话检查，并将失败情况排除在路由器错误路径之外 */
  async function guard<T>(
    to: NavigationLocation,
    from: NavigationLocation,
    check: () => Promise<T>,
  ) {
    try {
      const destination = await check()
      clear()
      return destination
    } catch (error) {
      return report(error, to, from) ? abortNavigation() : undefined
    }
  }

  return { failure, clear, report, guard }
}
