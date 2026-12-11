<script setup lang="ts">
import type { Application } from '@cerunite/sdk/api'
import type { ApplicationDraft } from '~/utils/applicationForm'
const { t } = useLocale()
/** 绑定由本节编辑的应用程序草稿 */
const draft = defineModel<ApplicationDraft>({ required: true })
/** 接收保存的应用，并判断其操作是否当前不可用 */
defineProps<{ application: Application; busy: boolean; secretPending: boolean }>()
/** 请求轮换应用密钥或移除应用 */
const emit = defineEmits<{ rotate: []; remove: [] }>()
</script>
<template>
  <section class="panel mt-6 grid gap-5 border-error/30 p-6">
    <h2 class="section-title">{{ t('ui.danger_zone') }}</h2>
    <div class="grid gap-2">
      <label class="flex w-fit items-center gap-3 text-sm">
        <input
          v-model="draft.disabled"
          data-validation-field="disabled"
          aria-describedby="disable-application-hint"
          type="checkbox"
          class="toggle toggle-sm"
        />
        {{ t('ui.disable_this_application') }}
      </label>
      <p id="disable-application-hint" class="muted text-sm leading-relaxed">
        {{ t('ui.disabling_prevents_further_sign_ins_save_settings_to_apply') }}
      </p>
    </div>
    <div class="flex flex-wrap items-center gap-2 border-t border-base-300 pt-4">
      <button
        v-if="application.kind === 'confidential'"
        type="button"
        class="btn btn-outline"
        :disabled="busy || secretPending"
        @click="emit('rotate')"
      >
        {{ t('ui.rotate_secret') }}
      </button>
      <button
        type="button"
        class="btn btn-outline btn-error"
        :disabled="busy"
        @click="emit('remove')"
      >
        {{ t('ui.delete_application') }}
      </button>
    </div>
  </section>
</template>
