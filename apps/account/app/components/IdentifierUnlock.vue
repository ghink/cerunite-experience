<script setup lang="ts">
const { t } = useLocale()
const sdk = useCeruniteAPI('admin')
const { busy, error, success, run } = useFeedback()
const identifier = ref('')

/** 清除输入的标识符导致的登录失败和锁定问题 */
async function unlock() {
  await run(async () => {
    await sdk.call('postAdminSecurityUnlock', { body: { identifier: identifier.value } })
    identifier.value = ''
  }, t('ui.the_identifier_lock_and_failure_counter_have_been_cleared'))
}
</script>
<template>
  <section class="panel mt-6 p-6">
    <h2 class="section-title">{{ t('ui.unlock_identifier') }}</h2>
    <form class="mt-4 flex flex-wrap items-end gap-3" @submit.prevent="unlock">
      <label class="field grow"
        >{{ t('ui.username_email_or_phone_number')
        }}<input v-model.trim="identifier" class="input" required maxlength="254" /></label
      ><button type="submit" class="btn btn-outline h-12" :disabled="busy">
        {{ t('ui.unlock') }}
      </button>
    </form>
    <FormFeedback :error="error" :success="success" class="mt-4" />
  </section>
</template>
