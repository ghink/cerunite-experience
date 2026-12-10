<script setup lang="ts">
const { t } = useLocale()
/** 接收冲突的解释以及是否正在执行其他操作 */
defineProps<{ message: string; busy: boolean }>()
/** 请求保留包含当前更改的最新保存值 */
const emit = defineEmits<{ rebase: [] }>()
</script>
<template>
  <section class="alert alert-warning mb-5 flex-col items-start gap-3" role="status">
    <p>{{ message }}</p>
    <button type="button" class="btn btn-sm" :disabled="busy" @click="emit('rebase')">
      {{ t('ui.load_the_latest_version_and_keep_my_changes') }}
    </button>
  </section>
</template>
