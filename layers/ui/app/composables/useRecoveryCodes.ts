/** 保存新生成的恢复码，直到用户确认保存 */
export function useRecoveryCodes(): RecoveryCodes {
  const { t } = useLocale()
  const { name: brand } = useBranding()
  const { user } = useAccount()

  // 区分正在签发和已经返回但尚未确认保存的凭据，避免下一次操作覆盖明文
  const credential = useOneTimeCredential()
  const source = ref<'enrolment' | 'regeneration'>('enrolment')
  const codes = computed(() => (credential.secret.value ? credential.secret.value.split('\n') : []))
  const unavailable = computed(() => credential.issuing.value || credential.pending.value)

  /** 在发放过程中保护数据，并保留返回的代码直到收到确认 */
  async function issue(
    deliveredBy: typeof source.value,
    operation: () => Promise<{ recovery_codes: string[] }>,
  ) {
    if (unavailable.value) return false
    return credential.issue(async () => {
      const result = await operation()
      if (!credential.accept(result.recovery_codes.join('\n'))) return false
      source.value = deliveredBy
      return true
    })
  }

  /** 将显示的代码下载为文本文件 */
  function download() {
    if (!credential.pending.value) return
    const text = t('ui.2_recovery_codes_account_0_each_code_can_only_be', {
      2: brand.value,
      0: user.value?.uid,
      1: codes.value.join('\n'),
    })
    saveFile(new Blob([text], { type: 'text/plain;charset=utf-8' }), 'recovery-codes.txt')
  }

  return {
    codes,
    source,
    pending: credential.pending,
    unavailable,
    issue,
    download,
    clear: credential.clear,
  }
}

/** 描述两步验证形式中共享的恢复代码状态 */
export interface RecoveryCodes {
  /** 包含正在等待收集的恢复代码 */
  codes: ComputedRef<string[]>
  /** 标识发出当前代码的操作 */
  source: Ref<'enrolment' | 'regeneration'>
  /** 报告已颁发的代码是否仍待收集 */
  pending: ComputedRef<boolean>
  /** 报告是否可以颁发另一个凭据 */
  unavailable: ComputedRef<boolean>
  /** 从一次成功的凭据操作中获取代码 */
  issue: (
    deliveredBy: 'enrolment' | 'regeneration',
    operation: () => Promise<{ recovery_codes: string[] }>,
  ) => Promise<boolean>
  /** 下载已发放的恢复代码 */
  download: () => void
  /** 忘记收集到的恢复代码 */
  clear: () => void
}
