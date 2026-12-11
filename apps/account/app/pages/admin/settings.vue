<script setup lang="ts">
import type { InstanceSettings } from '@cerunite/sdk/api'
import { deliverySettingKeys } from '~/utils/messageSettings'
const { t } = useLocale()
const { confirm } = useConfirmation()
const { apply: applyBranding } = useBranding()
definePageMeta({ middleware: 'admin' })
useHead(() => ({ title: t('ui.account_and_security_settings') }))
const sdk = useCeruniteAPI('admin')
const instance = useInstanceSettings()
const publicConfiguration = usePublicConfig()
const { busy, error, success, run } = useFeedback()
type Settings = Omit<
  InstanceSettings,
  (typeof deliverySettingKeys)[number] | 'brand_name_i18n' | 'brand_tagline_i18n' | 'revision'
> & {
  brand_name_i18n: Record<string, string>
  brand_tagline_i18n: Record<string, string>
}
const settings = ref<Settings | null>(null),
  words = ref(''),
  allowed = ref(''),
  blocked = ref('')
/** 将保存的身份设置应用于可编辑字段 */
function applySettings(current: InstanceSettings) {
  const { revision: _revision, ...identity } = structuredClone(toRaw(current))
  for (const key of deliverySettingKeys) delete (identity as Partial<InstanceSettings>)[key]
  settings.value = {
    ...identity,
    brand_name_i18n: identity.brand_name_i18n ?? {},
    brand_tagline_i18n: identity.brand_tagline_i18n ?? {},
  }
  words.value = settings.value.block_words.join('\n')
  allowed.value = settings.value.allowed_email_domains.join('\n')
  blocked.value = settings.value.blocked_email_domains.join('\n')
}
const formDraft = useFormDraft(() => ({
  settings: settings.value,
  words: words.value,
  allowed: allowed.value,
  blocked: blocked.value,
}))

// 离开编辑页前检查草稿，存在未保存改动时交给用户决定
useUnsavedChangesGuard(() => formDraft.dirty.value)
/** 将编辑过的值分割成非空行 */
const lines = (s: string) =>
  s
    .split('\n')
    .map((x) => x.trim())
    .filter(Boolean)
/** 表示提交的可编辑字段，即身份设置 */
function identityInput(draft: ReturnType<typeof formDraft.capture>) {
  return {
    ...draft.settings,
    block_words: lines(draft.words),
    allowed_email_domains: lines(draft.allowed),
    blocked_email_domains: lines(draft.blocked),
  }
}
const saved = useSettingsRevision({
  capture: formDraft.capture,
  saved: formDraft.saved,
  reset: formDraft.reset,
  /** 恢复身份字段及其可编辑列表 */
  restore(draft) {
    settings.value = draft.settings
    words.value = draft.words
    allowed.value = draft.allowed
    blocked.value = draft.blocked
  },
  fields: identityInput,
  apply: applySettings,
})
const { load, outdated, revision } = saved
onMounted(() => run(load))
/** 在明确丢弃当前草稿后重新加载保存的设置 */
async function reload() {
  // 使用已保存的实例配置重建表单前，先确认用户是否愿意放弃当前草稿
  if (
    formDraft.dirty.value &&
    !(await confirm({
      title: t('ui.reload_saved_settings'),
      message: t('ui.reloading_will_discard_your_unsaved_changes_continue'),
      action: t('ui.discard_changes_and_reload'),
      danger: true,
    }))
  )
    return
  await run(() => load(true))
}

// 把表单控件与服务端字段路径关联，使提交错误能定位到对应输入项
const validation = useConfigurationValidation(() => JSON.stringify(formDraft.capture()))
/** 保存提交的身份设置，同时保留后续输入的数据 */
async function save() {
  await run(
    () =>
      validation.execute(async () => {
        // 保存这次提交的草稿副本，以便在请求返回后辨认用户随后输入的改动
        const submitted = formDraft.capture()
        const stored = await sdk
          .call('patchAdminSettings', {
            body: { ...identityInput(submitted), expected_revision: revision.value },
          })
          .catch(saved.observe)
        instance.invalidate()
        publicConfiguration.invalidate()
        revision.value = stored.revision
        formDraft.accept(submitted, () => {
          applySettings(stored)
        })
        applyBranding(stored)
      }),
    t('ui.account_and_security_policies_saved'),
  )
}
/** 在保留此页面上所做的更改的同时加载最新设置 */
async function rebase() {
  await run(saved.rebase, saved.summary)
}
</script>
<template>
  <div>
    <PageHeading
      eyebrow="IDENTITY SETTINGS"
      :title="t('ui.account_and_security_settings')"
      :description="t('ui.configure_the_sign_in_experience_and_account_protection_policies')"
      ><button type="button" class="btn btn-outline" :disabled="busy" @click="reload">
        {{ t('ui.reload_saved_settings') }}
      </button></PageHeading
    ><FormFeedback :error="error" :success="success" class="mb-5" />
    <RevisionConflictNotice
      v-if="outdated"
      :message="t('ui.another_administrator_has_saved_newer_settings_so_your_changes_are')"
      :busy="busy"
      @rebase="rebase"
    />
    <SigningKeys />
    <p v-if="!settings && busy" class="panel empty-state" role="status">{{ t('ui.loading') }}</p>
    <form
      :ref="validation.form"
      novalidate
      @input="validation.clear"
      @change="validation.clear"
      v-if="settings"
      class="space-y-6"
      @submit.prevent="save"
    >
      <section class="panel space-y-5 p-6">
        <h2 class="section-title">{{ t('ui.account_and_branding') }}</h2>
        <LocalisedTextInput
          v-model="settings.brand_name"
          field="brand_name"
          v-model:translations="settings.brand_name_i18n"
          :label="t('ui.brand_name')"
          :maxlength="80"
          required
        />
        <label class="field"
          >{{ t('ui.brand_logo_url')
          }}<input
            v-model.trim="settings.brand_logo_url"
            data-validation-field="brand_logo_url"
            class="input"
            type="url"
            maxlength="2048"
            placeholder="https://…"
        /></label>
        <label class="field"
          >{{ t('ui.logo_url_for_dark_backgrounds')
          }}<input
            v-model.trim="settings.brand_logo_light_url"
            data-validation-field="brand_logo_light_url"
            class="input"
            type="url"
            maxlength="2048"
            placeholder="https://…"
        /></label>
        <label class="field"
          >{{ t('ui.favicon_url')
          }}<input
            v-model.trim="settings.brand_favicon_url"
            data-validation-field="brand_favicon_url"
            class="input"
            type="url"
            maxlength="2048"
            placeholder="https://…"
        /></label>
        <LocalisedTextInput
          v-model="settings.brand_tagline"
          field="brand_tagline"
          v-model:translations="settings.brand_tagline_i18n"
          :label="t('ui.brand_tagline')"
          :maxlength="160"
        />
        <p class="muted text-xs">
          {{ t('ui.customise_the_site_name_and_images_empty_image_fields_use') }}
        </p>
        <div class="field-grid grid gap-5 sm:grid-cols-2">
          <label class="field"
            >{{ t('ui.terms_url')
            }}<input
              v-model.trim="settings.terms_url"
              data-validation-field="terms_url"
              type="url"
              class="input"
              placeholder="https://…" /></label
          ><label class="field"
            >{{ t('ui.privacy_policy_url')
            }}<input
              v-model.trim="settings.privacy_url"
              data-validation-field="privacy_url"
              type="url"
              class="input"
              placeholder="https://…"
          /></label>
        </div>
        <label class="field">
          {{ t('ui.preferred_sign_in') }}
          <select
            v-model="settings.login_preference"
            class="select"
            data-validation-field="login_preference"
          >
            <option value="password">{{ t('ui.password_first') }}</option>
            <option value="code">{{ t('ui.code_first') }}</option>
          </select>
          <small class="muted">{{ t('ui.preferred_sign_in_help') }}</small>
        </label>
        <label class="flex items-center gap-3 text-sm"
          ><input
            v-model="settings.registration"
            data-validation-field="registration"
            type="checkbox"
            class="toggle toggle-primary toggle-sm"
          />{{ t('ui.enable_self_service_registration') }}</label
        >
      </section>
      <section class="panel space-y-5 p-6">
        <h2 class="section-title">{{ t('ui.device_sign_in') }}</h2>
        <label class="flex items-center gap-3 text-sm"
          ><input
            v-model="settings.device_authorization_enabled"
            data-validation-field="device_authorization_enabled"
            type="checkbox"
            class="toggle toggle-primary toggle-sm"
          />{{ t('ui.enable_device_authorisation') }}</label
        >
        <p class="muted text-xs">
          {{ t('ui.let_users_confirm_sign_in_on_tvs_and_other_devices_2') }}
        </p>
      </section>
      <section class="panel space-y-5 p-6">
        <h2 class="section-title">{{ t('ui.dynamic_applications') }}</h2>
        <label class="flex items-center gap-3 text-sm"
          ><input
            v-model="settings.client_id_metadata_enabled"
            data-validation-field="client_id_metadata_enabled"
            type="checkbox"
            class="toggle toggle-primary toggle-sm"
          />{{ t('ui.allow_applications_to_connect_themselves') }}</label
        >
        <p class="muted text-xs">
          {{ t('ui.allow_applications_that_have_not_been_manually_registered_to_request') }}
        </p>
      </section>
      <section class="panel space-y-5 p-6">
        <h2 class="section-title">{{ t('ui.password_policy') }}</h2>
        <div class="field-grid grid gap-5 sm:grid-cols-3">
          <label class="field"
            >{{ t('ui.minimum_length')
            }}<input
              v-model.number="settings.min_length"
              data-validation-field="min_length"
              type="number"
              min="12"
              max="96"
              required
              class="input" /></label
          ><label class="field"
            >{{ t('ui.minimum_character_categories')
            }}<select
              v-model.number="settings.min_classes"
              data-validation-field="min_classes"
              class="select h-12"
            >
              <option :value="0">{{ t('ui.no_limit') }}</option>
              <option :value="1">{{ t('ui.1_category') }}</option>
              <option :value="2">{{ t('ui.2_categories') }}</option>
              <option :value="3">{{ t('ui.3_categories') }}</option>
              <option :value="4">{{ t('ui.4_categories') }}</option>
            </select></label
          ><label class="field"
            >{{ t('ui.password_lifetime_days')
            }}<input
              v-model.number="settings.password_max_age_days"
              data-validation-field="password_max_age_days"
              type="number"
              min="0"
              max="9999"
              required
              class="input"
            /><small>{{ t('ui.0_means_passwords_do_not_expire_by_age') }}</small></label
          >
        </div>
        <label class="flex items-center gap-3 text-sm"
          ><input
            v-model="settings.reject_repeated"
            data-validation-field="reject_repeated"
            type="checkbox"
            class="checkbox checkbox-sm"
          />{{ t('ui.reject_repeated_characters_or_patterns') }}</label
        ><label class="flex items-center gap-3 text-sm"
          ><input
            v-model="settings.reject_user_info"
            data-validation-field="reject_user_info"
            type="checkbox"
            class="checkbox checkbox-sm"
          />{{ t('ui.reject_passwords_containing_user_information') }}</label
        ><label class="flex items-start gap-3 text-sm"
          ><input
            v-model="settings.breach_check"
            data-validation-field="breach_check"
            type="checkbox"
            class="checkbox checkbox-sm"
          /><span
            >{{ t('ui.check_breached_passwords')
            }}<small class="muted mt-1 block">{{
              t('ui.prevent_users_from_choosing_compromised_passwords_new_passwords_cannot_be')
            }}</small></span
          ></label
        ><label class="field"
          >{{ t('ui.blocked_words')
          }}<textarea
            v-model="words"
            data-validation-field="block_words"
            class="textarea"
            rows="3"
            :placeholder="t('ui.one_per_line_case_insensitive')"
          />
        </label>
        <p class="muted text-xs">
          {{ t('ui.new_or_reset_initial_passwords_must_be_changed_at_password') }}
        </p>
      </section>
      <section class="panel space-y-5 p-6">
        <h2 class="section-title">{{ t('ui.browser_session_lifetimes') }}</h2>
        <div class="field-grid grid gap-5 sm:grid-cols-2">
          <label class="field">
            {{ t('ui.account_session_minutes') }}
            <input
              v-model.number="settings.account_session_minutes"
              data-validation-field="account_session_minutes"
              type="number"
              min="1"
              max="129600"
              required
              class="input"
            />
          </label>
          <label class="field">
            {{ t('ui.admin_session_minutes') }}
            <input
              v-model.number="settings.admin_session_minutes"
              data-validation-field="admin_session_minutes"
              type="number"
              min="1"
              max="1440"
              required
              class="input"
            />
          </label>
        </div>
        <p class="muted text-xs">{{ t('ui.session_lifetimes_apply_on_issue') }}</p>
      </section>
      <section class="panel space-y-5 p-6">
        <h2 class="section-title">{{ t('ui.sign_in_identifier_lockout') }}</h2>
        <div class="field-grid grid gap-5 sm:grid-cols-3">
          <label class="field"
            >{{ t('ui.consecutive_failures')
            }}<input
              v-model.number="settings.lockout_attempts"
              data-validation-field="lockout_attempts"
              type="number"
              min="3"
              max="100"
              required
              class="input" /></label
          ><label class="field"
            >{{ t('ui.counting_window_minutes')
            }}<input
              v-model.number="settings.lockout_window_minutes"
              data-validation-field="lockout_window_minutes"
              type="number"
              min="1"
              max="1440"
              required
              class="input" /></label
          ><label class="field"
            >{{ t('ui.lock_duration_minutes')
            }}<input
              v-model.number="settings.lockout_minutes"
              data-validation-field="lockout_minutes"
              type="number"
              min="1"
              max="1440"
              required
              class="input"
          /></label>
        </div>
        <p class="muted text-xs">
          {{ t('ui.temporarily_limit_sign_in_after_repeated_failures_to_reduce_abuse') }}
        </p>
      </section>
      <section class="panel space-y-5 p-6">
        <h2 class="section-title">{{ t('ui.email_domain_rules') }}</h2>
        <p class="muted text-xs">
          {{ t('ui.applies_to_registration_and_new_email_binding_existing_accounts_can') }}
        </p>
        <div class="field-grid grid gap-5 sm:grid-cols-2">
          <label class="field"
            >{{ t('ui.allowed_registration_domains')
            }}<textarea
              v-model="allowed"
              data-validation-field="allowed_email_domains"
              class="textarea"
              rows="4"
              :placeholder="t('ui.leave_empty_for_no_restriction_one_per_line')"
            /></label
          ><label class="field"
            >{{ t('ui.blocked_registration_domains')
            }}<textarea
              v-model="blocked"
              data-validation-field="blocked_email_domains"
              class="textarea"
              rows="4"
              :placeholder="t('ui.one_per_line_overrides_the_allow_list')"
            />
          </label>
        </div>
      </section>
      <section class="panel space-y-5 p-6">
        <h2 class="section-title">{{ t('ui.scheduled_cleanup') }}</h2>
        <label class="field">
          {{ t('ui.retention_batch_rows') }}
          <input
            v-model.number="settings.retention_batch"
            data-validation-field="retention_batch"
            type="number"
            min="100"
            max="100000"
            required
            class="input"
          />
          <small>{{ t('ui.retention_batch_next_run') }}</small>
        </label>
      </section>
      <button type="submit" class="btn btn-primary" :disabled="busy">
        {{ t('ui.save_settings_2') }}
      </button>
    </form>
    <IdentifierUnlock />
  </div>
</template>
