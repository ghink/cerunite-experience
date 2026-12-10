<script setup lang="ts">
import type { CaptchaConfig, CaptchaProof } from '../composables/useApi'
const { t, locale } = useLocale()
const { resolved: theme } = useTheme()
/** 接收配置的公开验证质询 */
const props = defineProps<{ config: CaptchaConfig }>()
interface Turnstile {
  /** 创建验证组件 */
  render(el: HTMLElement, options: Record<string, unknown>): string
  /** 启动验证质询 */
  execute(id: string): void
  /** 移除验证组件 */
  remove(id: string): void
}
interface GeeTest {
  /** 注册小部件准备就绪的回调 */
  onReady(cb: () => void): GeeTest
  /** 注册验证成功回调 */
  onSuccess(cb: () => void): GeeTest
  /** 注册验证失败回调 */
  onError(cb: () => void): GeeTest
  /** 注册质询关闭回调 */
  onClose(cb: () => void): GeeTest
  /** 显示验证质询 */
  showCaptcha(): void
  /** 返回完成的验证凭证 */
  getValidate(): Omit<CaptchaProof, 'provider'> | false
  /** 释放验证实例 */
  destroy(): void
}
interface Providers {
  turnstile?: Turnstile
  initGeetest4?: (options: Record<string, unknown>, ready: (obj: GeeTest) => void) => void
}
/** 返回平台验证桥梁 */
const providers = () => window as unknown as Providers
const container = ref<HTMLElement | null>(null),
  failure = ref('')
let widget = '',
  geetest: GeeTest | undefined,
  cancelPending: (() => void) | undefined,
  disposed = false
/** 释放验证小部件和待处理的资源 */
function cleanup() {
  if (widget) {
    providers().turnstile?.remove(widget)
    widget = ''
  }
  geetest?.destroy()
  geetest = undefined
}
/** 等待配置的提供方脚本加载 */
async function load() {
  const kind = props.config.provider
  if (kind === 'turnstile' ? providers().turnstile : providers().initGeetest4) return

  // 同一提供方共用页面中的脚本元素，等待脚本就绪时设置超时
  await new Promise<void>((resolve, reject) => {
    const id = `cerunite-${kind}`
    const existing = document.getElementById(id) as HTMLScriptElement | null
    const script = existing ?? providerScript(id, kind)
    const timer = setTimeout(timedOut, 10000)

    script.addEventListener('load', loaded, { once: true })
    script.addEventListener('error', failed, { once: true })
    if (!existing) document.head.appendChild(script)

    /** 发布监听器并完成脚本读取 */
    function finish(error?: Error) {
      clearTimeout(timer)
      script.removeEventListener('load', loaded)
      script.removeEventListener('error', failed)
      if (error) reject(error)
      else resolve()
    }

    /** 成功加载脚本 */
    function loaded() {
      finish()
    }

    /** 在拒绝之前，先移除失败的提供方脚本 */
    function failed() {
      script.remove()
      finish(ErrCaptchaUnavailable)
    }

    /** 阻止未响应的脚本加载并删除该脚本 */
    function timedOut() {
      script.remove()
      finish(ErrCaptchaLoadTimeout)
    }
  })
}

/** 为选定的验证提供方创建脚本元素 */
function providerScript(id: string, kind: CaptchaConfig['provider']) {
  const script = document.createElement('script')
  script.id = id
  script.src =
    kind === 'turnstile'
      ? 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
      : 'https://static.geetest.com/v4/gt4.js'
  script.async = true
  return script
}

/** 使用凭证或质询完成待处理的质询 */
type FinishChallenge = (proof?: CaptchaProof, error?: Error) => void

/** 渲染并运行 Turnstile 验证组件 */
function startTurnstile(el: HTMLElement, action: string, finish: FinishChallenge) {
  const api = providers().turnstile
  if (!api) {
    finish()
    return
  }

  // 将验证服务的成功、过期和失败回调收束到同一次交互，随后才触发验证
  widget = api.render(el, {
    sitekey: props.config.public_key,
    action,
    execution: 'execute',
    appearance: 'interaction-only',
    theme: theme.value,
    language: locale.value === 'en' ? 'en' : 'zh-cn',
    /** 返回完成的转门凭证 */
    callback: (token: string) => {
      finish({ provider: 'turnstile', token })
    },

    /** 失败的浏览器质询结束 */
    'error-callback': () => {
      finish()
    },
    /** 一旦结果不再有效，就终止质询 */
    'expired-callback': () => {
      finish()
    },
  })
  api.execute(widget)
}

/** 如果质询尚未解决，则启动 GeeTest 并移交验证实例 */
function startGeeTest(finish: FinishChallenge, isSettled: () => boolean) {
  const init = providers().initGeetest4
  if (!init) {
    finish()
    return
  }

  init(
    {
      captchaId: props.config.public_key,
      product: 'bind',
      protocol: 'https://',
      language: locale.value === 'en' ? 'eng' : 'zho',
      /** 当提供方离线时，终止验证 */
      offlineCb: () => {
        finish()
      },
      /** 当提供方拒绝质询时，结束验证 */
      onError: () => {
        finish()
      },
    },
    ready,
  )

  /** 注册质询回调或销毁已失效的实例 */
  function ready(instance: GeeTest) {
    // 验证组件可能在加载期间被关闭，迟到的实例需要立即销毁
    if (isSettled() || disposed) {
      instance.destroy()
      return
    }
    geetest = instance
    instance.onReady(show).onSuccess(complete).onError(failed).onClose(failed)

    /** 在提供方准备就绪后显示一个活跃的质询 */
    function show() {
      if (!isSettled()) instance.showCaptcha()
    }

    /** 返回已完成的 GeeTest 凭证的提供方字段 */
    function complete() {
      const proof = instance.getValidate()
      if (
        !proof ||
        !proof.lot_number ||
        !proof.captcha_output ||
        !proof.pass_token ||
        !proof.gen_time
      ) {
        finish()
        return
      }
      finish({
        provider: 'geetest',
        lot_number: proof.lot_number,
        captcha_output: proof.captcha_output,
        pass_token: proof.pass_token,
        gen_time: proof.gen_time,
      })
    }

    /** 失败的或被驳回的质询 */
    function failed() {
      finish()
    }
  }
}

/** 执行一个提供方的质询，并设置单次超时和取消功能 */
function challenge(el: HTMLElement, action: string) {
  return new Promise<CaptchaProof>((resolve, reject) => {
    let settled = false
    const timer = setTimeout(() => {
      finish(undefined, ErrCaptchaTimeout)
    }, 90000)
    cancelPending = () => {
      finish(undefined, ErrVerificationCancelled)
    }

    if (props.config.provider === 'turnstile') startTurnstile(el, action, finish)
    else startGeeTest(finish, () => settled)

    /** 完成并仅释放一次此质询 */
    function finish(proof?: CaptchaProof, error?: Error) {
      if (settled) return
      settled = true
      clearTimeout(timer)
      cancelPending = undefined
      if (proof) resolve(proof)
      else reject(error ?? ErrCaptchaIncomplete)
    }
  })
}

/** 请求该操作的人工验证凭证 */
async function verify(action: string): Promise<CaptchaProof> {
  failure.value = ''
  cancelPending?.()
  cleanup()

  try {
    await load()
    if (disposed || !container.value) throw ErrVerificationCancelled
    return await challenge(container.value, action)
  } catch (e) {
    cancelPending?.()
    cleanup()
    failure.value = e instanceof Error ? apiErrorMessage(e) : t('ui.human_verification_failed')
    throw e
  }
}
onBeforeUnmount(() => {
  disposed = true
  cancelPending?.()
  cleanup()
})
/** 提供请求验证凭证的方法 */
defineExpose({ verify })
</script>
<template>
  <div>
    <div ref="container" />
    <p v-if="failure" class="mt-2 text-xs text-error" role="alert">{{ failure }}</p>
  </div>
</template>
