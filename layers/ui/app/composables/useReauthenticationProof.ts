import {
  ApiError,
  type AccountUser,
  type ApiAudience,
  type ReauthenticationInput,
} from '@cerunite/sdk/api'

/** 验证能够接收确认代码的联系人 */
export type ContactChannel = 'email' | 'phone'

/** 列出可以接收代码的账号的联系人，并追踪选定的一个 */
function useContactChannels(user: Ref<AccountUser | null>) {
  const preferred = ref<ContactChannel | ''>('')
  const contacts = computed(() => ({
    email: user.value?.email || '',
    phone: user.value?.phone || '',
  }))
  const channels = computed(() =>
    (['email', 'phone'] as const).filter((item) => contacts.value[item]),
  )

  const channel = computed<ContactChannel | ''>({
    /** 读取选定的联系人，如果账号没有该联系人，则使用第一个联系人 */
    get: () =>
      preferred.value && channels.value.includes(preferred.value)
        ? preferred.value
        : (channels.value[0] ?? ''),
    /** 选择接收下一个确认代码的联系人 */
    set: (value) => {
      preferred.value = value
    },
  })
  return { contacts, channels, channel }
}

/** 保存在步骤之间接收焦点的控件的模板引用 */
function useProofControls() {
  return {
    passwordInput: ref<HTMLInputElement | null>(null),
    codeInput: ref<HTMLInputElement | null>(null),
    sendControl: ref<HTMLButtonElement | null>(null),
  }
}

/** 为会话作用域发送确认代码，并保留其投递通知 */
function useContactDelivery(
  audience: () => ApiAudience,
  user: Ref<AccountUser | null>,
  /** 选择此验证的联系渠道 */
  channel: Ref<ContactChannel | ''>,
) {
  const { t } = useLocale()
  const account = useCeruniteAPI('account')
  const administrator = useCeruniteAPI('admin')

  // 重发按钮和倒计时共用同一个截止时间，避免每次渲染重新开始计时
  const cooldown = useResendCooldown()
  const notice = ref('')
  const delivery = useVerificationChallenge(() => ({
    channel: channel.value,
    audience: audience(),
    uid: user.value?.uid || '',
  }))
  watch(delivery.challenge, withdrawNotice, { flush: 'sync' })

  /** 在质询不再可用后，移除投递通知 */
  function withdrawNotice(current: string) {
    if (!current) notice.value = ''
  }

  /** 请求捕获的联系人和会话作用域的确认码 */
  function deliver(snapshot: { channel: string; audience: string }) {
    const body = snapshot.channel ? { channel: snapshot.channel as ContactChannel } : {}
    return snapshot.audience === 'admin'
      ? administrator.call('postAdminAuthReauthCode', { body })
      : account.call('postAuthReauthCode', { body })
  }

  /** 向选定的联系人发送确认码，并启动重新发送延迟 */
  async function sendCode() {
    const received: { channel?: ContactChannel } = {}
    let delivered: boolean
    try {
      delivered = await delivery.issue(async (snapshot) => {
        const result = await deliver(snapshot)
        received.channel = result.channel
        return result
      })
    } catch (failure) {
      cooldown.follow(failure)
      throw failure
    }

    // 仅针对仍被选中的联系人发布投递内容
    if (!delivered) return false
    cooldown.start(60)
    notice.value =
      received.channel === 'phone'
        ? t('ui.a_code_has_been_sent_to_your_phone')
        : t('ui.a_code_has_been_sent_to_your_email_address')
    return true
  }

  return { delivery, notice, wait: cooldown.remaining, sendCode }
}

/** 更新选定的会话，并仅替换当前的请求凭证 */
function useRenewal(audience: () => ApiAudience, account: ReturnType<typeof useAccount>) {
  const accountAPI = useCeruniteAPI('account')
  const administratorAPI = useCeruniteAPI('admin')
  const administrator = useAdmin()
  let active = true
  onScopeDispose(() => {
    active = false
  }, true)

  /** 仅在原始会话仍然有效时应用旋转的凭证请求 */
  async function renew(body: ReauthenticationInput) {
    const scope = audience()
    const session = scope === 'admin' ? administrator : account
    const uid = account.user.value?.uid
    const previous = session.csrf.value
    const result =
      scope === 'admin'
        ? await administratorAPI.call('postAdminAuthReauth', { body })
        : await accountAPI.call('postAuthReauth', { body })

    // 等待验证结果期间可能更换了账号或会话，只有当前页面仍属于同一账号才接收新的 CSRF 凭据
    if (!active || !uid || account.user.value?.uid !== uid || session.user.value?.uid !== uid)
      return false
    if (!result.csrf_token) throw ErrQueryFailed
    if (session.csrf.value !== previous && session.csrf.value !== result.csrf_token) return false
    session.acceptProof(result.csrf_token)
    return true
  }

  return renew
}

/** 收集账号可用于更新最近身份验证的凭据 */
export function useReauthenticationProof(audience: () => ApiAudience): ReauthenticationProof {
  const account = useAccount()
  const { user } = account
  const controls = useProofControls()
  const selection = useContactChannels(user)
  const contact = useContactDelivery(audience, user, selection.channel)
  const renew = useRenewal(audience, account)
  const password = ref('')
  const factorCode = ref('')
  const contactRequired = ref(false)
  const { challenge, code: contactCode } = contact.delivery

  // 推导出该账号拥有什么
  const withoutPassword = computed(
    () => contactRequired.value || user.value?.has_password === false,
  )
  const secondFactor = computed(() => !!user.value?.totp_enabled)

  /** 提交输入的凭据，并在服务器要求时切换到联系确认状态 */
  async function submit() {
    const code = factorCode.value || undefined
    try {
      return await renew(
        withoutPassword.value
          ? {
              challenge_id: challenge.value,
              contact_code: contactCode.value,
              ...(code && { code }),
            }
          : { password: password.value, ...(code && { code }) },
      )
    } catch (failure) {
      if (failure instanceof ApiError && failure.errorKey === 'contact_reauthentication_required')
        contactRequired.value = true
      throw failure
    }
  }

  /** 在保持提供的质询可使用的同时，清除所有输入的秘密信息 */
  function clearSecrets() {
    password.value = ''
    factorCode.value = ''
    contactCode.value = ''
  }

  /** 清除输入的密钥以及所使用的质询信息 */
  function reset() {
    clearSecrets()
    contact.delivery.clear()
  }

  /** 将焦点移动到下一个用于控制账号的控件 */
  function focus() {
    if (!withoutPassword.value) controls.passwordInput.value?.focus()
    else if (challenge.value) controls.codeInput.value?.focus()
    else controls.sendControl.value?.focus()
  }

  const { notice, wait, sendCode } = contact
  const entries = { password, contactCode, factorCode, challenge, notice, wait }
  const actions = { sendCode, submit, clearSecrets, reset, focus }
  return { withoutPassword, secondFactor, ...selection, ...controls, ...entries, ...actions }
}

/** 描述了验证对话和内嵌面板共享的凭据状态 */
export interface ReauthenticationProof {
  /** 通过选定的联系渠道请求代码 */
  sendCode: () => Promise<boolean>
  /** 提交通过验证表单收集的凭证 */
  submit: () => Promise<boolean>
  /** 忘记输入的身份验证凭据 */
  clearSecrets: () => void
  /** 将验证控件恢复到初始状态 */
  reset: () => void
  /** 聚焦下一个相关的验证控制 */
  focus: () => void
  /** 保存此次验证输入的密码 */
  password: Ref<string>
  /** 持有交付给账号联系人的代码 */
  contactCode: Ref<string>
  /** 持有验证器或恢复码 */
  factorCode: Ref<string>
  /** 标识当前的联系验证质询 */
  challenge: Ref<string>
  /** 包含关于当前验证步骤的反馈 */
  notice: Ref<string>
  /** 包含剩余的重新发送延迟时间，以秒为单位 */
  wait: Ref<number>
  /** 恢复焦点时引用密码字段 */
  passwordInput: Ref<HTMLInputElement | null>
  /** 引用已传递的代码字段 */
  codeInput: Ref<HTMLInputElement | null>
  /** 请求新代码的控制器 */
  sendControl: Ref<HTMLButtonElement | null>
  /** 列出可用的联系地址 */
  contacts: ComputedRef<{ email: string; phone: string }>
  /** 列出提供给该账号的联系渠道 */
  channels: ComputedRef<('email' | 'phone')[]>
  /** 选择此验证的联系渠道 */
  channel: WritableComputedRef<'' | ContactChannel>
  /** 判断该账号是否须通过验证联系方式来代替密码验证 */
  withoutPassword: ComputedRef<boolean>
  /** 判断本次验证是否要求第二因素 */
  secondFactor: ComputedRef<boolean>
}
