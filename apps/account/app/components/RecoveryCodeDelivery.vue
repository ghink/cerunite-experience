<script setup lang="ts">
/** 接收恢复代码和可以显示这些代码的表单 */
defineProps<{ recovery: RecoveryCodes; source: 'enrolment' | 'regeneration' }>()
const { t } = useLocale()
</script>

<template>
  <OneTimeSecret
    v-if="recovery.source.value === source"
    class="mt-6"
    heading="h4"
    lines
    :value="recovery.codes.value.join('\n')"
    :title="t('ui.keep_your_recovery_codes_safe')"
    :label="t('ui.recovery_codes')"
    :hint="t('ui.these_codes_are_shown_only_once_use_one_to_sign')"
    :download-action="recovery.download"
    :download-label="t('ui.download_recovery_codes')"
    @acknowledged="recovery.clear"
  />
</template>
