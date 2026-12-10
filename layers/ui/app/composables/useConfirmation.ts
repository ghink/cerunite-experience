import type { ShallowRef } from 'vue'

/** 描述用户需要确认的一个决策 */
export interface ConfirmationRequest {
  /** 命名决策 */
  title: string
  /** 该决策改变了什么 */
  message: string
  /** 标记确认决策的控制项 */
  action: string
  /** 标记移除数据或访问的决策 */
  danger?: boolean
  /** 在确认决策之前，必须输入此确切文本 */
  phrase?: string
  /** 为接收所需文本的字段进行标记 */
  phraseLabel?: string
}

/** 持开放决策，并决定如何回应 */
export interface PendingConfirmation extends ConfirmationRequest {
  /** 一旦做出决定 */
  settle: (accepted: boolean) => void
}

const pendingByApp = new WeakMap<object, ShallowRef<PendingConfirmation | null>>()

/** 返回当前 Nuxt 应用程序的开放决策 */
function confirmationState() {
  const app = useNuxtApp()
  let pending = pendingByApp.get(app)
  if (!pending) {
    pending = shallowRef<PendingConfirmation | null>(null)
    pendingByApp.set(app, pending)
  }
  return pending
}

/** 描述了 useConfirmation 返回的状态和操作信息 */
interface ConfirmationState {
  pending: ShallowRef<PendingConfirmation | null>
  confirm: (request: ConfirmationRequest) => Promise<boolean>
  answer: (accepted: boolean) => void
}

/** 通过共享的确认对话要求用户确认决策 */
export function useConfirmation(): ConfirmationState {
  const pending = confirmationState()

  /** 打开一个决策并以其答案进行解决，拒绝仍然开放的决策 */
  function confirm(request: ConfirmationRequest): Promise<boolean> {
    pending.value?.settle(false)
    return new Promise<boolean>((resolve) => {
      const entry: PendingConfirmation = {
        ...request,
        /** 当该决定仍处于开放状态时，关闭此决定并报告结果 */
        settle(accepted) {
          if (pending.value === entry) pending.value = null
          resolve(accepted)
        },
      }
      pending.value = entry
    })
  }

  /** 响应开放决策 */
  function answer(accepted: boolean) {
    pending.value?.settle(accepted)
  }

  return { pending, confirm, answer }
}
