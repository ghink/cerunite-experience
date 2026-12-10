<script setup lang="ts">
import type { ApplicationDraft } from '~/utils/applicationForm'
const { t } = useLocale()
/** 绑定由本节编辑的应用程序草稿 */
const draft = defineModel<ApplicationDraft>({ required: true })
const scopes = useApplicationScopes()
</script>
<template>
  <section class="panel space-y-5 p-6">
    <h2 class="section-title">{{ t('ui.user_data_permissions') }}</h2>
    <p class="muted text-sm">
      {{ t('ui.choose_the_data_this_application_may_request_users_must_give') }}
    </p>
    <label
      v-for="scope in scopes"
      :key="scope.key"
      class="flex items-start gap-4 rounded-xl border border-base-300 p-4"
      ><input
        v-model="draft.allowed_scopes"
        data-validation-field="allowed_scopes"
        type="checkbox"
        class="checkbox checkbox-sm mt-1"
        :value="scope.key"
        :disabled="scope.key === 'openid'"
      /><span
        ><span class="block text-sm font-medium">{{ scope.label }}</span
        ><small class="muted mt-1 block">{{ scope.description }}</small></span
      ></label
    >
  </section>
</template>
