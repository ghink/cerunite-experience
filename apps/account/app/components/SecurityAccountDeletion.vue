<script setup lang="ts">
import type { AccountDeletionRequest } from '@cerunite/sdk/api'
const { t } = useLocale()
const { user } = useAccount()
const sdk = useCeruniteAPI('account')
const { busy, error, success, run } = useFeedback()
const deleteUID = ref('')
const deletionRequest = ref<AccountDeletionRequest | null>(null)
const deletionLoaded = ref(false)

/** 加载对账号可见的删除请求 */
async function loadDeletion() {
  deletionRequest.value = (await sdk.call('getAccountDeletionRequest')).request
  deletionLoaded.value = true
}

onMounted(() => run(loadDeletion))

/** 提交一个已通过账号标识符确认的删除请求 */
async function requestDeletion() {
  await run(async () => {
    const result = await sdk.call('postAccountDeletionRequest', {
      body: { confirm_uid: deleteUID.value },
    })
    deletionRequest.value = result.request
    deleteUID.value = ''
  }, t('ui.your_deletion_request_is_awaiting_support_review_you_can_continue'))
}

/** 撤销待处理的删除请求，并显示确认的结果 */
async function withdrawDeletion() {
  const pending = deletionRequest.value
  if (pending?.status !== 'pending') return
  await run(async () => {
    await sdk.call('postAccountDeletionRequestByIdWithdraw', { params: { id: pending.id } })
    deletionRequest.value = { ...pending, status: 'withdrawn' }
  }, t('ui.the_deletion_request_has_been_withdrawn'))
}
</script>
<template>
  <section class="panel border-error/30 p-6" aria-labelledby="security-deletion-title">
    <h2 id="security-deletion-title" class="section-title">{{ t('ui.close_account') }}</h2>
    <p class="muted mt-2 text-xs">
      {{ t('ui.deletion_requires_support_approval_you_can_withdraw_before_review_and') }}
    </p>
    <FormFeedback :error="error" :success="success" />
    <div v-if="!deletionLoaded" class="mt-4">
      <p class="muted text-sm">
        {{
          busy
            ? t('ui.loading_deletion_requests')
            : t('ui.unable_to_load_deletion_requests_try_again')
        }}
      </p>
      <button type="button" v-if="!busy" class="btn btn-outline mt-3" @click="run(loadDeletion)">
        {{ t('ui.try_again') }}
      </button>
    </div>
    <div
      v-else-if="deletionRequest?.status === 'pending'"
      class="mt-4 rounded-xl bg-warning-soft p-4"
    >
      <p class="text-sm font-medium">{{ t('ui.deletion_request_awaiting_review') }}</p>
      <p class="muted mt-2 text-xs">
        {{ t('ui.requested_on_0', { 0: displayDate(deletionRequest.created_at) }) }}
      </p>
      <div class="mt-4 flex flex-wrap gap-3">
        <button type="button" class="btn btn-outline" :disabled="busy" @click="withdrawDeletion">
          {{ t('ui.withdraw_deletion_request') }}
        </button>
        <button type="button" class="btn btn-ghost" :disabled="busy" @click="run(loadDeletion)">
          {{ t('ui.refresh_status') }}
        </button>
      </div>
    </div>
    <template v-else>
      <div
        v-if="deletionRequest?.status === 'rejected'"
        class="mt-4 rounded-xl bg-base-200 p-4 text-sm"
      >
        <p class="font-medium">{{ t('ui.deletion_request_rejected') }}</p>
        <p class="muted mt-2 whitespace-pre-wrap break-words">
          {{ deletionRequest.rejection_reason }}
        </p>
        <p class="muted mt-2 text-xs">
          {{ t('ui.reviewed_on_0', { 0: displayDate(deletionRequest.reviewed_at || undefined) }) }}
        </p>
      </div>
      <p v-if="deletionRequest?.status === 'withdrawn'" class="muted mt-4 text-sm">
        {{ t('ui.the_deletion_request_has_been_withdrawn') }}
      </p>
      <form class="mt-4 flex flex-wrap items-end gap-3" @submit.prevent="requestDeletion">
        <label class="field grow"
          >{{ t('ui.enter_your_uid_to_confirm')
          }}<input
            v-model.trim="deleteUID"
            class="input mono"
            :placeholder="user?.uid"
            required
            maxlength="12" /></label
        ><button
          type="submit"
          class="btn btn-outline h-12 text-error"
          :disabled="busy || deleteUID !== user?.uid"
        >
          {{ t('ui.request_account_deletion') }}
        </button>
      </form>
    </template>
  </section>
</template>
