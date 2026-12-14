import {
  browserSupportsWebAuthn,
  browserSupportsWebAuthnAutofill,
  startAuthentication,
  startRegistration,
  WebAuthnAbortService,
} from '@simplewebauthn/browser'
import type {
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
} from '@simplewebauthn/browser'
import type { PasskeyChallenge, PasskeyInput, PasskeyJSON } from '@cerunite/sdk/api'

/** 报告该浏览器是否能够创建和使用通行密钥 */
export function passkeysSupported(): boolean {
  return browserSupportsWebAuthn()
}

/** 该浏览器是否能够通过凭据自动填充提供通行密钥 */
export function passkeyAutofillSupported(): Promise<boolean> {
  return browserSupportsWebAuthnAutofill()
}

/** 取消此窗口的待处理浏览器通行密钥提示 */
export function cancelPasskeyPrompt(): void {
  WebAuthnAbortService.cancelCeremony()
}

/** 将浏览器拒绝的未响应请求、被 dismiss 或超时的情况进行命名 */
const unanswered = ['NotAllowedError', 'AbortError', 'ERROR_CEREMONY_ABORTED']

/** 运行一个浏览器通行密钥提示，在没有得到回答的情况下结束时返回空值 */
async function prompt(
  ceremony: () => Promise<unknown>,
  refusals: Record<string, InterfaceError> = {},
): Promise<PasskeyJSON | null> {
  try {
    return (await ceremony()) as PasskeyJSON
  } catch (failure) {
    const name = failure instanceof Error ? failure.name : ''
    const code = failure instanceof Error && 'code' in failure ? failure.code : ''
    if (unanswered.includes(name) || (typeof code === 'string' && unanswered.includes(code))) {
      return null
    }
    throw (refusals[name] ?? ErrPasskeyUnavailable).withCause(failure)
  }
}

/** 要求浏览器回答一个登录质询，并返回完成质询的输入 */
export async function passkeyAssertion(
  challenge: PasskeyChallenge,
  useBrowserAutofill = false,
): Promise<PasskeyInput | null> {
  const optionsJSON = challenge.public_key as unknown as PublicKeyCredentialRequestOptionsJSON
  const credential = await prompt(() => startAuthentication({ optionsJSON, useBrowserAutofill }))
  return credential && { challenge_id: challenge.challenge_id, credential }
}

/** 要求浏览器为注册质询创建一个通行密钥，并返回完成该过程的输入 */
export async function passkeyRegistration(
  challenge: PasskeyChallenge,
  name: string,
): Promise<PasskeyInput | null> {
  const optionsJSON = challenge.public_key as unknown as PublicKeyCredentialCreationOptionsJSON
  const credential = await prompt(() => startRegistration({ optionsJSON }), {
    InvalidStateError: ErrPasskeyRegistered,
  })
  return credential && { challenge_id: challenge.challenge_id, credential, name }
}
