<script setup lang="ts">
import type { ApplicationDraft } from '~/utils/applicationForm'
const { t } = useLocale()
/** 绑定由本节编辑的应用程序草稿 */
const draft = defineModel<ApplicationDraft>({ required: true })
/** 验证该应用是否为新应用，以及其类别是否仍可更改 */
defineProps<{ creating: boolean; busy: boolean }>()
const applicationTypes = useApplicationTypes()
</script>
<template>
  <section class="panel space-y-6 p-6">
    <h2 class="section-title">{{ t('ui.application_information') }}</h2>
    <label class="field"
      >{{ t('ui.application_type')
      }}<select
        v-model="draft.application_type"
        data-validation-field="application_type"
        data-validation-group="kind mini_program.platform"
        class="select"
        :disabled="busy && creating"
      >
        <option
          v-for="type in applicationTypes"
          :key="type.id"
          :value="type.id"
          :disabled="
            !creating && (type.id === 'traditional_web') !== (draft.kind === 'confidential')
          "
        >
          {{ type.label }}
        </option>
      </select></label
    >
    <LocalisedTextInput
      v-model="draft.name"
      v-model:translations="draft.name_i18n"
      field="name"
      :label="t('ui.application_name')"
      :maxlength="80"
      required
    />
    <LocalisedTextInput
      v-model="draft.description"
      v-model:translations="draft.description_i18n"
      field="description"
      :label="t('ui.description')"
      :maxlength="500"
      multiline
    />
    <label class="field"
      >{{ t('ui.sign_in_redirect_uris')
      }}<textarea
        v-model="draft.redirects"
        data-validation-field="redirect_uris"
        class="textarea mono"
        rows="3"
        :required="draft.kind === 'confidential'"
        placeholder="https://app.example.com/callback"
      /><small>{{ t('ui.enter_the_full_return_address_after_sign_in_one_per') }}</small></label
    ><label class="field"
      >{{ t('ui.post_logout_redirect_uris_optional')
      }}<textarea
        v-model="draft.logoutRedirects"
        data-validation-field="post_logout_redirect_uris"
        class="textarea mono"
        rows="2"
        placeholder="https://app.example.com/"
      />
    </label>
  </section>
</template>
