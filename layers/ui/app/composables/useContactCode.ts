import type { CaptchaProof, MessageDeliveryAvailability } from '@cerunite/sdk/api'

/** 描述了验证代码所关联的联系人、目的和授权请求 */
export interface ContactCodeBinding extends Record<string, string> {
  /** 持有接收代码的电子邮件地址或电话号码 */
  identifier: string
  /** 代码验证的认证操作名称 */
  purpose: 'login' | 'register' | 'reset'
  /** 标识待处理的授权请求，当存在此类请求时 */
  request_id: string
}

/** 描述请求和接收代码的字段的控制机制 */
interface ContactCodeControls {
  /** 将焦点移动到代码字段 */
  focus: () => void
  /** 将焦点移动到请求代码的控件 */
  focusRequest: () => void
}

/** 描述了当前可用的代码通道以及被接受用于当前目的联系人 */
function contactCodeChannels(
  binding: () => ContactCodeBinding,
  delivery: () => MessageDeliveryAvailability | undefined,
) {
  const { t } = useLocale()
  const email = computed(() => !!delivery()?.email[binding().purpose])
  const sms = computed(() => !!delivery()?.sms[binding().purpose])
  const codeAvailable = computed(() => email.value || sms.value)
  const contactLabel = computed(() => {
    if (email.value === sms.value) return t('ui.email_or_phone')
    return email.value ? t('ui.email_address') : t('ui.phone_number_2')
  })

  // 当前联系方式须有可用投递渠道，才能向该地址申请验证码
  const canSendCode = computed(() => {
    const { identifier } = binding()
    if (identifier.includes('@'))
      return email.value && !identifier.startsWith('@') && !identifier.endsWith('@')
    return sms.value && identifier.startsWith('+') && /\d/.test(identifier)
  })
  return { codeAvailable, canSendCode, contactLabel }
}

/** 描述了 useContactCode 返回的状态和操作信息 */
interface ContactCodeState {
  codeAvailable: ComputedRef<boolean>
  canSendCode: ComputedRef<boolean>
  contactLabel: ComputedRef<string>
  challenge: Ref<string>
  code: Ref<string>
  cooldown: Ref<number>
  notice: ComputedRef<string>
  field: Ref<ContactCodeControls | null>
  sending: Ref<boolean>
  clear: () => void
  send: () => Promise<void>
  required: () => void
}

/** 验证输入的联系人的验证码，并将其与该联系人绑定 */
export function useContactCode(
  binding: () => ContactCodeBinding,
  delivery: () => MessageDeliveryAvailability | undefined,
  captcha: (action: string) => Promise<CaptchaProof | undefined>,
  run: (action: () => Promise<void>) => Promise<void>,
): ContactCodeState {
  const { t } = useLocale()
  const sdk = useCeruniteAPI('account')

  // 重发按钮和倒计时共用同一个截止时间，避免每次渲染重新开始计时
  const resend = useResendCooldown()
  const field = ref<ContactCodeControls | null>(null)
  const sending = ref(false)
  const { codeAvailable, canSendCode, contactLabel } = contactCodeChannels(binding, delivery)

  // 验证码输入跟随当前挑战，接收地址或验证用途改变时一起清理
  const { challenge, code, clear: clearChallenge, issue } = useVerificationChallenge(binding)
  const notice = computed(() => {
    if (!challenge.value) return ''
    return binding().identifier.includes('@') ? t('ui.check_code_email') : t('ui.check_code_sms')
  })

  /** 忘记已交付的代码及其重新发送延迟 */
  function clear() {
    clearChallenge()
    resend.clear()
  }

  /** 请求捕获的联系人信息和授权请求对应的验证码 */
  async function deliver(snapshot: ContactCodeBinding, isCurrent: () => boolean) {
    const { identifier, purpose, request_id } = snapshot
    const proof = await captcha('send_code')
    if (!isCurrent() || !canSendCode.value) return
    const body = { identifier, purpose, request_id, ...(proof && { captcha: proof }) }
    return sdk.call('postAuthCode', { body })
  }

  /** 提供代码并报告该代码是否属于仍输入的联系人 */
  async function request() {
    sending.value = true
    try {
      return await issue(deliver)
    } catch (failure) {
      resend.follow(failure)
      throw failure
    } finally {
      sending.value = false
    }
  }

  /** 请求验证码，开始重新发送延迟，并将焦点移动到代码字段 */
  async function send() {
    if (!canSendCode.value) return
    await run(async () => {
      if (!(await request())) return
      resend.start(60)
      field.value?.focus()
    })
  }

  /** 拒绝在请求代码之前进行的提交，并将焦点转移到请求控制上 */
  function required() {
    if (!challenge.value) {
      field.value?.focusRequest()
      throw ErrVerificationCodeNotRequested
    }
    if (!isContactCode(code.value)) {
      field.value?.focus()
      throw ErrVerificationCodeInvalid
    }
  }

  return {
    codeAvailable,
    canSendCode,
    contactLabel,
    challenge,
    code,
    cooldown: resend.remaining,
    notice,
    field,
    sending,
    clear,
    send,
    required,
  }
}
