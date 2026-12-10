<script setup lang="ts">
/** 获取用户的临时访问状态以及管理员可执行的操作 */
const props = defineProps<{
  uid: string
  eligible: boolean
  revocable: boolean
  totpEnabled: boolean
  passwordExpiresAt: string | null
  totpPausedUntil: string | null
  refresh: () => Promise<unknown>
}>()
const { t, locale } = useLocale()
const sdk = useCeruniteAPI('admin')
const { busy, error, success, mutate } = useConfirmedMutation()
const showPassword = ref(false)
const delivery = useOneTimeCredential()
const { secret: issuedPassword, clear: clearIssued } = delivery
const password = ref(''),
  passwordMinutes = ref(60),
  totpMinutes = ref(60)
const now = ref(Date.now())
let timer: ReturnType<typeof setInterval> | undefined
onMounted(() => {
  timer = setInterval(() => {
    now.value = Date.now()
  }, 15000)
})
onBeforeUnmount(() => {
  clearInterval(timer)
})
let active = true
onScopeDispose(() => {
  active = false
  clearPasswords()
})
watch(() => props.uid, clearPasswords)
/** 清除所有临时密码值 */
function clearPasswords() {
  password.value = ''
  clearIssued()
  showPassword.value = false
}
const passwordActive = computed(
  () => !!props.passwordExpiresAt && Date.parse(props.passwordExpiresAt) > now.value,
)
const totpPaused = computed(
  () => !!props.totpPausedUntil && Date.parse(props.totpPausedUntil) > now.value,
)
const durations = useTranslated(() => [
  { value: 15, label: t('ui.15_minutes') },
  { value: 60, label: t('ui.1_hour') },
  { value: 240, label: t('ui.4_hours') },
  { value: 1440, label: t('ui.24_hours') },
])
/** 生成临时支持密码 */
function generate() {
  password.value = crypto.randomUUID() + 'aA1!'
  showPassword.value = true
}
/** 保存临时账号访问设置 */
function change(kind: 'temporary-password' | 'totp-pause', enable: boolean) {
  // 固定确认框打开时的账号，提交时还要检查当前页面和账号是否仍允许这项操作
  const params = { uid: props.uid }
  return mutate(
    {
      title: t('ui.temporary_access'),
      message: enable
        ? t('ui.enable_temporary_access_it_will_end_automatically_when_it_expires')
        : t('ui.end_now_sessions_created_through_temporary_access_will_also_end'),
      action: enable ? t('ui.enable') : t('ui.end_now'),
    },
    update,
    {
      /** 在确认后验证更改的所有者及资格 */
      current: () => props.uid === params.uid && (enable ? props.eligible : props.revocable),
      message: t('ui.temporary_access_settings_updated'),
      refresh: props.refresh,
    },
  )

  /** 将已确认的访问变更应用于拥有此表单的账号 */
  async function update() {
    if (kind === 'temporary-password') {
      await updatePassword(params, enable)
    } else if (enable) {
      await sdk.call('postAdminUsersByUidTotpPause', {
        params,
        body: { duration_minutes: totpMinutes.value },
      })
    } else await sdk.call('deleteAdminUsersByUidTotpPause', { params })
  }
}

/** 撤销临时密码，仅保留该密码用于拥有该账号的账号 */
async function updatePassword(params: { uid: string }, enable: boolean) {
  if (!enable) {
    await sdk.call('deleteAdminUsersByUidTemporaryPassword', { params })
    if (active && params.uid === props.uid) clearPasswords()
    return
  }

  const value = password.value
  await delivery.issue(() =>
    sdk.call('postAdminUsersByUidTemporaryPassword', {
      params,
      body: { password: value, duration_minutes: passwordMinutes.value },
    }),
  )

  // 只把结果应用到仍在使用的页面和当前选中的资源
  if (!active || params.uid !== props.uid) return
  clearIssued()
  delivery.accept(value)
  password.value = ''
}
</script>

<template>
  <section class="panel p-6">
    <h2 class="section-title">{{ t('ui.temporary_access') }}</h2>
    <p class="muted mt-2 text-xs">
      {{ t('ui.allow_time_limited_sign_in_for_special_situations_while_keeping') }}
    </p>
    <FormFeedback :error="error" :success="success" />
    <OneTimeSecret
      class="mt-5"
      :value="issuedPassword"
      :title="t('ui.save_the_enabled_temporary_password')"
      :hint="t('ui.copy_the_password_and_deliver_it_securely_to_the_user')"
      :label="t('ui.temporary_password')"
      @acknowledged="clearIssued"
    />
    <div class="mt-5 space-y-6">
      <div>
        <h3 class="font-medium">{{ t('ui.temporary_password') }}</h3>
        <p class="muted mt-2 text-xs">
          {{
            passwordActive
              ? t('ui.active_until_0', { 0: new Date(passwordExpiresAt!).toLocaleString(locale) })
              : t('ui.not_enabled')
          }}
        </p>
        <form
          class="mt-4 grid gap-4 sm:grid-cols-2"
          @submit.prevent="change('temporary-password', true)"
        >
          <label class="field"
            >{{ t('ui.temporary_password')
            }}<input
              v-model="password"
              :type="showPassword ? 'text' : 'password'"
              autocomplete="new-password"
              class="input"
              minlength="12"
              maxlength="128"
              required
              :disabled="busy || !eligible || !!issuedPassword"
          /></label>
          <label class="field"
            >{{ t('ui.valid_for')
            }}<select
              v-model="passwordMinutes"
              class="select"
              :disabled="busy || !eligible || !!issuedPassword"
            >
              <option v-for="item in durations" :key="item.value" :value="item.value">
                {{ item.label }}
              </option>
            </select></label
          >
          <label class="flex items-center gap-2 text-sm sm:col-span-2"
            ><input v-model="showPassword" type="checkbox" class="checkbox checkbox-sm" />{{
              t('ui.show_temporary_password')
            }}</label
          >
          <div class="flex flex-wrap gap-3 sm:col-span-2">
            <button
              type="button"
              class="btn btn-outline btn-sm"
              :disabled="busy || !eligible || !!issuedPassword"
              @click="generate"
            >
              {{ t('ui.generate_random_password') }}
            </button>
            <button
              type="submit"
              class="btn btn-primary btn-sm"
              :disabled="busy || !eligible || !!issuedPassword"
            >
              {{
                passwordActive
                  ? t('ui.replace_temporary_password')
                  : t('ui.enable_temporary_password')
              }}
            </button>
            <button
              v-if="passwordActive"
              type="button"
              class="btn btn-outline btn-sm"
              :disabled="busy || !revocable"
              @click="change('temporary-password', false)"
            >
              {{ t('ui.invalidate_now') }}
            </button>
          </div>
        </form>
      </div>
      <div class="border-t border-base-300 pt-5">
        <h3 class="font-medium">{{ t('ui.temporarily_pause_totp') }}</h3>
        <p class="muted mt-2 text-xs">
          {{ t('ui.pause_verification_codes_at_sign_in_and_resume_automatically_when') }}
        </p>
        <p class="muted mt-2 text-xs">
          {{
            totpPaused
              ? t('ui.paused_until_0', { 0: new Date(totpPausedUntil!).toLocaleString(locale) })
              : t('ui.not_paused')
          }}
        </p>
        <form
          class="mt-4 flex flex-wrap items-end gap-3"
          @submit.prevent="change('totp-pause', true)"
        >
          <label class="field w-full sm:w-48"
            >{{ t('ui.pause_duration')
            }}<select
              v-model="totpMinutes"
              class="select"
              :disabled="busy || !eligible || !totpEnabled"
            >
              <option v-for="item in durations" :key="item.value" :value="item.value">
                {{ item.label }}
              </option>
            </select></label
          >
          <button
            type="submit"
            class="btn btn-outline"
            :disabled="busy || !eligible || !totpEnabled"
          >
            {{ t('ui.pause_totp') }}
          </button>
          <button
            v-if="totpPaused"
            type="button"
            class="btn btn-outline"
            :disabled="busy || !revocable"
            @click="change('totp-pause', false)"
          >
            {{ t('ui.resume_totp_now') }}
          </button>
        </form>
      </div>
    </div>
  </section>
</template>
