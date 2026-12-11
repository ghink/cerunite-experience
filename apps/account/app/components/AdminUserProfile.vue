<script setup lang="ts">
/** 接收被管理的账号的共享状态 */
const props = defineProps<{ editor: AdminUserEditor }>()
const { t } = useLocale()
const { busy, error, success, run } = useFeedback()
const { data: publicConfig } = usePublicConfig()
const avatarFile = ref<HTMLInputElement | null>(null)
const uploads = computed(() => !!publicConfig.value?.avatar_upload_enabled)

/** 上传选定的个人头像 */
async function updateAvatar(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  await run(async () => {
    if (file.size > 5 * 1024 * 1024) throw ErrImageTooLarge
    await props.editor.uploadAvatar(file)
  }, t('ui.avatar_updated'))
  input.value = ''
}

/** 移除当前的个人资料图片 */
async function removeAvatar() {
  await run(props.editor.removeAvatar, t('ui.avatar_removed'))
}

/** 在请求过程中保存输入的信息，同时保留输入的个人资料 */
async function save() {
  let saved = false
  await run(
    async () => {
      saved = await props.editor.save()
    },
    () => (saved ? t('ui.user_profile_saved_contact_changes_require_the_user_to_sign') : ''),
  )
}

/** 在保持此表单中进行的更改的同时加载最新的个人资料 */
async function rebase() {
  await run(props.editor.rebase, () =>
    props.editor.contested.length
      ? t('ui.profile_fields_changed_by_both_editors', {
          0: props.editor.contested.length,
          1: props.editor.contested.join(', '),
        })
      : t('ui.the_latest_profile_is_loaded_and_your_changes_are_kept_2'),
  )
}
</script>
<template>
  <section v-if="editor.detail" class="panel p-6 sm:p-7">
    <h2 class="section-title mb-6">{{ t('ui.user_profile') }}</h2>
    <FormFeedback :error="error" :success="success" class="mb-5" />
    <div v-if="editor.self && editor.selfRefreshError" class="notice mb-5">
      <p role="status">{{ t('ui.profile_session_refresh_pending') }}</p>
      <button
        type="button"
        class="btn btn-sm"
        :disabled="editor.selfRefreshing"
        @click="editor.refreshSelf"
      >
        {{ t('ui.refresh') }}
      </button>
    </div>
    <RevisionConflictNotice
      v-if="editor.competing"
      :message="t('ui.someone_else_has_changed_this_user_s_profile_so_your')"
      :busy="busy"
      @rebase="rebase"
    />
    <div class="mb-6 flex flex-wrap items-center gap-5">
      <AccountAvatar
        :src="editor.detail.user.avatar_url"
        :name="editor.detail.user.display_name"
        class="h-20 w-20 text-2xl"
      />
      <div>
        <h3 class="text-sm font-semibold">{{ t('ui.avatar') }}</h3>
        <p class="muted mt-2 text-xs">
          {{ t('ui.choose_an_image_up_to_5_mb_it_will_be') }}
        </p>
        <p v-if="!uploads" class="muted mt-2 text-xs">
          {{ t('ui.avatar_uploads_are_not_available_yet') }}
        </p>
        <div class="mt-3 flex flex-wrap gap-2">
          <input
            ref="avatarFile"
            type="file"
            accept="image/jpeg,image/png,image/webp"
            class="sr-only"
            :aria-label="t('ui.choose_an_avatar')"
            :disabled="busy || !uploads"
            @change="updateAvatar"
          />
          <button
            type="button"
            class="btn btn-sm"
            :disabled="busy || !uploads"
            @click="avatarFile?.click()"
          >
            {{ busy ? t('ui.processing') : t('ui.upload_avatar') }}
          </button>
          <button
            v-if="editor.detail.user.avatar_url"
            type="button"
            class="btn btn-sm"
            :disabled="busy"
            @click="removeAvatar"
          >
            {{ t('ui.remove_avatar') }}
          </button>
        </div>
      </div>
    </div>
    <form class="space-y-5" @submit.prevent="save">
      <div class="field-grid grid gap-5 sm:grid-cols-2">
        <label class="field"
          >{{ t('ui.nickname')
          }}<input v-model.trim="editor.draft.display_name" class="input" v-bind="displayNameLimit"
        /></label>
        <label class="field"
          >{{ t('ui.email')
          }}<input
            v-model.trim="editor.draft.email"
            class="input"
            type="email"
            maxlength="254"
            :disabled="editor.self" /></label
        ><label class="field"
          >{{ t('ui.phone_number')
          }}<input
            v-model.trim="editor.draft.phone"
            class="input"
            type="tel"
            maxlength="32"
            :placeholder="t('ui.include_country_code_e_g_8613800138000')"
            :disabled="editor.self"
        /></label>
      </div>
      <p v-if="editor.self" class="muted text-xs">
        <NuxtLink class="link" to="/security#contacts">{{ t('ui.manage_own_contacts') }}</NuxtLink>
      </p>
      <label
        v-if="editor.contactsChanged"
        class="flex items-start gap-3 rounded-xl bg-warning-soft p-4 text-sm text-warning"
        ><input
          v-model="editor.draft.contacts_verified"
          type="checkbox"
          class="checkbox checkbox-sm mt-0.5"
          required
        /><span>{{ t('ui.i_have_verified_that_these_contact_details_belong_to_the') }}</span></label
      >
      <label class="field"
        >{{ t('ui.sign_in_username')
        }}<input
          v-model.trim="editor.draft.username"
          class="input"
          maxlength="128"
          pattern="[A-Za-z_][A-Za-z0-9_]{0,127}"
          :disabled="editor.self"
        /><small>{{
          t('ui.start_with_a_letter_or_underscore_names_are_case_sensitive')
        }}</small></label
      >
      <ProfileFields v-model="editor.draft.profile" include-language />
      <label class="field"
        >{{ t('ui.custom_data')
        }}<textarea
          v-model="editor.draft.custom"
          class="textarea mono text-xs"
          rows="8"
          spellcheck="false"
        /><small>{{ t('ui.store_additional_information_for_administrative_use') }}</small></label
      >
      <div class="flex flex-wrap items-center justify-between gap-4">
        <p class="muted text-xs">
          {{ t('ui.last_changed_0', { 0: displayDate(editor.detail.user.updated_at) }) }}
        </p>
        <button
          type="submit"
          class="btn btn-primary"
          :disabled="busy || !editor.dirty || editor.competing"
        >
          {{ t('ui.save_profile') }}
        </button>
      </div>
    </form>
  </section>
</template>
