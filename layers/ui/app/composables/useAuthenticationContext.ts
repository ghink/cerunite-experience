import type { LocationQueryValue } from 'vue-router'
/** 描述了 useAuthenticationContext 返回的状态和操作 */
interface AuthenticationContextState {
  request: ComputedRef<string>
  next: ComputedRef<LocationQueryValue | LocationQueryValue[] | undefined>
  preserve: ComputedRef<Record<string, string>>
  binding: ComputedRef<string>
}

/** 读取授权请求，并返回是否打开了身份验证页面的目标 */
export function useAuthenticationContext(): AuthenticationContextState {
  const route = useRoute()
  const request = computed(() =>
    typeof route.query.request === 'string' ? route.query.request : '',
  )
  const next = computed(() => route.query.next)
  const preserve = computed(
    () => loginDestination(request.value, next.value, false, route.query.ui_locales).query,
  )

  // 请求标识和返回目的地共同标识这次认证，表单可据此识别导航切换
  const binding = computed(() => JSON.stringify([request.value, next.value]))
  return { request, next, preserve, binding }
}
