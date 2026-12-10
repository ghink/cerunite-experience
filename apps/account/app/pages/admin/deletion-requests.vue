<script setup lang="ts">
import type { ApiResponse } from '@cerunite/sdk/api'
const { t } = useLocale()
definePageMeta({ middleware: 'admin' })
useHead(() => ({ title: t('ui.account_deletion_review') }))
const sdk = useCeruniteAPI('admin')
const verification = useReauthentication()
const { user } = useAccount()
const { busy, error, success, run } = useFeedback()
/** 描述一个删除请求，包括其账号的名称以及该账号是否仍然存在 */
type ReviewRequest = ApiResponse<'getAdminDeletionRequests'>['items'][number]
const requests = usePagedQuery({
  preserveDraft: true,
  filters: { status: 'pending' },
  addressed: true,
  /** 验证选定状态下请求中的一页内容，在空状态下则选择所有请求 */
  read: (filters, page, signal) =>
    sdk.call('getAdminDeletionRequests', { signal, query: { page, status: filters.status } }),
})
const { draft: filters, items, total, page } = requests
const labels = computed(() => ({
  pending: t('ui.awaiting_review_2'),
  approved: t('ui.approved'),
  rejected: t('ui.rejected'),
  withdrawn: t('ui.withdrawn'),
}))
const editor = ref<Pick<HTMLDialogElement, 'open' | 'showModal' | 'close'>>(),
  selected = ref<ReviewRequest | null>(null)
const decision = ref<'approve' | 'reject'>('reject'),
  reason = ref(''),
  confirmUID = ref('')
onMounted(requests.start)

/** 根据选定的决定，开启一个请求的审核 */
function open(item: ReviewRequest, value: 'approve' | 'reject') {
  selected.value = item
  decision.value = value
  reason.value = ''
  confirmUID.value = ''
  error.value = ''
  editor.value?.showModal()
}
/** 清除审核及其待定的身份验证继续操作 */
function clearReview() {
  verification.clear()
  editor.value?.close()
  selected.value = null
  reason.value = ''
  confirmUID.value = ''
}
/** 取消一个空闲的审核操作，但不保留待处理的操作 */
function cancelReview() {
  if (!busy.value) clearReview()
}
/** 在明确进行身份验证后，提交已确认的审核 */
async function review() {
  if (!selected.value || busy.value) return
  const item = selected.value
  const body = { decision: decision.value, reason: reason.value, confirm_uid: confirmUID.value }

  // 提交时沿用同一次审核捕获的账号、申请和决定，成功后关闭审核表单并刷新列表
  await run(
    async () => {
      await sdk.call('postAdminUsersByUidDeletionRequestsByIdReview', {
        params: { uid: item.user_uid, id: item.id },
        body,
      })
      clearReview()
      void requests.restart()
    },
    body.decision === 'approve'
      ? t('ui.the_request_was_approved_and_the_account_has_been_deleted')
      : t('ui.the_deletion_request_was_rejected_the_account_remains_available'),
  )
}
</script>
<template>
  <div>
    <PageHeading
      eyebrow="ACCOUNT DELETION REVIEW"
      :title="t('ui.account_deletion_review')"
      :description="
        t('ui.support_manually_reviews_deletion_requests_accounts_are_permanently_deleted_only')
      "
    >
      <button
        type="button"
        class="btn btn-outline"
        :disabled="busy || requests.loading.value"
        @click="requests.refresh"
      >
        {{ t('ui.refresh_data') }}
      </button>
    </PageHeading>

    <FormFeedback :error="selected ? '' : error" :success="success" class="mb-5" />
    <section class="panel overflow-hidden">
      <form class="flex flex-wrap items-end gap-3 p-5" @submit.prevent="requests.search">
        <label class="field"
          >{{ t('ui.request_status') }}
          <select v-model="filters.status" class="select">
            <option value="">{{ t('ui.all_statuses') }}</option>
            <option v-for="(label, key) in labels" :key="key" :value="key">{{ label }}</option>
          </select>
        </label>
        <button type="submit" class="btn btn-primary h-12" :disabled="requests.loading.value">
          {{ t('ui.search') }}
        </button>
      </form>
      <ReadState
        :loading="requests.loading.value"
        :loaded="requests.loaded.value"
        :error="requests.error.value"
        :empty="!items.length"
        :loading-text="t('ui.loading_deletion_requests')"
        :empty-text="t('ui.no_matching_deletion_requests')"
        @retry="requests.retry"
      >
        <div class="overflow-x-auto">
          <table class="data-table">
            <thead>
              <tr>
                <th>{{ t('ui.user') }}</th>
                <th>{{ t('ui.requested_at') }}</th>
                <th>{{ t('ui.request_status') }}</th>
                <th>{{ t('ui.review_outcome') }}</th>
                <th>{{ t('ui.actions') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="item in items" :key="item.id">
                <td>
                  <NuxtLink
                    v-if="item.user_exists"
                    :to="`/admin/users/${item.user_uid}`"
                    class="text-primary hover:underline"
                    >{{ item.display_name || item.user_uid }}</NuxtLink
                  >
                  <span v-else>{{ t('ui.account_deleted') }}</span>
                  <p class="mono muted mt-1 text-xs">{{ item.user_uid }}</p>
                </td>
                <td class="whitespace-nowrap text-xs">{{ displayDate(item.created_at) }}</td>
                <td>
                  <span
                    class="pill"
                    :class="
                      item.status === 'pending'
                        ? 'pill-off'
                        : item.status === 'rejected'
                          ? 'pill-danger'
                          : ''
                    "
                    >{{ labels[item.status] }}</span
                  >
                </td>
                <td class="max-w-sm text-xs">
                  <p v-if="item.rejection_reason" class="whitespace-pre-wrap break-words">
                    {{ item.rejection_reason }}
                  </p>
                  <p v-if="item.reviewed_at" class="muted mt-1">
                    {{ displayDate(item.reviewed_at) }} · {{ item.reviewer_uid }}
                  </p>
                  <p v-if="item.withdrawn_at" class="muted">{{ displayDate(item.withdrawn_at) }}</p>
                  <span v-if="item.status === 'pending'" class="muted">{{
                    t('ui.awaiting_support_review')
                  }}</span>
                </td>
                <td>
                  <div
                    v-if="item.status === 'pending' && item.user_uid !== user?.uid"
                    class="flex flex-wrap gap-2"
                  >
                    <button
                      type="button"
                      class="btn btn-outline btn-sm"
                      :disabled="busy"
                      @click="open(item, 'reject')"
                    >
                      {{ t('ui.reject') }}
                    </button>
                    <button
                      type="button"
                      class="btn btn-outline btn-sm text-error"
                      :disabled="busy"
                      @click="open(item, 'approve')"
                    >
                      {{ t('ui.approve_and_delete') }}
                    </button>
                  </div>
                  <span v-else-if="item.status === 'pending'" class="muted text-xs">{{
                    t('ui.another_administrator_must_review_this_request')
                  }}</span>
                  <span v-else class="muted">—</span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </ReadState>
      <PageControls
        :page="page"
        :total="total"
        :previous="requests.hasPrevious.value"
        :next="requests.hasNext.value"
        :busy="busy || requests.loading.value"
        @turn="requests.turn"
      />
    </section>
    <AppDialogue
      ref="editor"
      labelled-by="deletion-review-title"
      :blocked="busy"
      :dismiss="cancelReview"
    >
      <form v-if="selected" class="modal-box max-w-lg space-y-5" @submit.prevent="review">
        <h2 id="deletion-review-title" class="section-title">
          {{
            decision === 'approve'
              ? t('ui.approve_account_deletion')
              : t('ui.reject_deletion_request')
          }}
        </h2>
        <p class="text-sm">
          {{ selected.display_name || selected.user_uid }} ·
          <span class="mono">{{ selected.user_uid }}</span>
        </p>
        <template v-if="decision === 'approve'">
          <p class="rounded-xl bg-error-soft p-4 text-sm leading-relaxed text-error">
            {{ t('ui.approval_immediately_and_permanently_deletes_this_account_sign_in_methods') }}
          </p>
          <label class="field"
            >{{ t('ui.enter_the_user_uid_to_confirm_deletion')
            }}<input
              v-model.trim="confirmUID"
              class="input mono"
              autocomplete="off"
              required
              :placeholder="selected.user_uid"
              maxlength="12"
          /></label>
        </template>
        <label v-else class="field"
          >{{ t('ui.rejection_reason_visible_to_the_user')
          }}<CodePointTextarea
            v-model.trim="reason"
            class="textarea"
            rows="4"
            required
            :maximum="1000"
          />
        </label>
        <FormFeedback :error="error" />
        <div class="flex flex-wrap justify-end gap-3">
          <button type="button" class="btn btn-ghost" :disabled="busy" @click="cancelReview()">
            {{ t('ui.cancel') }}
          </button>
          <button
            type="submit"
            class="btn"
            :class="decision === 'approve' ? 'btn-error' : 'btn-primary'"
            :disabled="
              busy || (decision === 'approve' ? confirmUID !== selected.user_uid : !reason.trim())
            "
          >
            {{
              decision === 'approve'
                ? t('ui.approve_and_permanently_delete')
                : t('ui.confirm_rejection')
            }}
          </button>
        </div>
      </form>
    </AppDialogue>
  </div>
</template>
