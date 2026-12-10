<script setup lang="ts">
import type { ApiResponse } from '@cerunite/sdk/api'
/** 接收包含已锁定登录标识符的账号信息 */
const props = defineProps<{ uid: string }>()
const { t } = useLocale()
const sdk = useCeruniteAPI('admin')
const { busy, error, success, run } = useFeedback()
const locks = useLatestQuery<ApiResponse<'getAdminUsersByUidLockout'>>([])
const { data: lockouts, loading, loaded, error: readError } = locks

/** 读取账号的当前标识符锁定信息 */
function refresh() {
  return locks.load((signal) =>
    sdk.call('getAdminUsersByUidLockout', { params: { uid: props.uid }, signal }),
  )
}
onMounted(refresh)

/** 清除一个标识符锁定，并读取剩余的锁定信息 */
async function unlock(identifier: string) {
  await run(async () => {
    await sdk.call('postAdminSecurityUnlock', { body: { identifier } })
    await refresh()
  }, t('ui.sign_in_identifier_unlocked'))
}
</script>
<template>
  <section class="panel p-6">
    <div class="flex items-center justify-between gap-3">
      <h2 class="section-title">{{ t('ui.sign_in_identifier_lockout') }}</h2>
      <button type="button" class="btn btn-sm" :disabled="loading" @click="refresh">
        {{ t('ui.refresh') }}
      </button>
    </div>
    <p class="muted mt-2 text-xs">
      {{ t('ui.view_and_clear_temporary_locks_caused_by_failed_sign_in') }}
    </p>
    <FormFeedback :error="error" :success="success" />
    <ReadState
      :loading="loading"
      :loaded="loaded"
      :error="readError"
      :empty="!lockouts.length"
      :loading-text="t('ui.loading')"
      :empty-text="t('ui.no_sign_in_identifiers_to_check')"
      @retry="refresh"
    >
      <div
        v-for="item in lockouts"
        :key="item.identifier"
        class="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-base-300 pt-4 text-sm"
      >
        <div>
          <span class="mono">{{ item.identifier }}</span>
          <p class="muted mt-1 text-xs">
            {{
              item.locked
                ? t('ui.locked_for_approximately_0_more_minutes', {
                    0: Math.ceil(item.remaining_seconds / 60),
                  })
                : t('ui.not_locked')
            }}
          </p>
        </div>
        <button
          v-if="item.locked"
          type="button"
          class="btn btn-outline btn-sm"
          :disabled="busy || loading || !!readError"
          @click="unlock(item.identifier)"
        >
          {{ t('ui.unlock') }}
        </button>
      </div>
    </ReadState>
  </section>
</template>
