<script setup lang="ts">
const { locale, t } = useLocale()
definePageMeta({ middleware: 'admin' })
useHead(() => ({ title: t('ui.users') }))
const route = useRoute()
const { busy, error, success, run } = useFeedback()
const sdk = useCeruniteAPI('admin')
const verification = useReauthentication()
const sorts = ['newest', 'oldest', 'name_ascending', 'name_descending'] as const
const sizes = [25, 50, 100]

/** 从地址中返回一个被认可的目录排序 */
function requestedSort(value: string) {
  return sorts.find((option) => option === value)
}

/** 根据地址返回允许的目录页面大小 */
function requestedSize(value: string) {
  return sizes.find((option) => String(option) === value)
}

const directory = usePagedQuery({
  preserveDraft: true,
  filters: { q: '', disabled: '', admin: '', sort: '', page_size: '' },
  addressed: true,
  /** 读取与搜索文本匹配的账号中的一页信息，包括状态和角色 */
  read: (filters, page, signal) =>
    sdk.call('getAdminUsers', {
      signal,
      query: {
        page,
        q: filters.q || undefined,
        disabled: filters.disabled ? filters.disabled === 'true' : undefined,
        admin: filters.admin ? filters.admin === 'true' : undefined,
        sort: requestedSort(filters.sort),
        page_size: requestedSize(filters.page_size),
      },
    }),
})
const { draft: filters, items: users, total, page, pageSize } = directory
const batch = useUserDirectoryBatch(() => users.value, directory.refresh)
const { selected } = batch
const actions = ['disable', 'restore', 'password-link'] as const
const totalPages = computed(() => Math.max(1, Math.ceil(total.value / (pageSize.value || 25))))
const jumpTo = ref(page.value)
watch(page, (shown) => (jumpTo.value = shown))
const nameOrder = computed(() =>
  directory.filters.value.sort === 'name_ascending'
    ? 'ascending'
    : directory.filters.value.sort === 'name_descending'
      ? 'descending'
      : undefined,
)
const registrationOrder = computed(() =>
  nameOrder.value
    ? undefined
    : directory.filters.value.sort === 'oldest'
      ? 'ascending'
      : 'descending',
)
const sortLabels = computed(() => ({
  newest: t('ui.newest_accounts_first'),
  oldest: t('ui.oldest_accounts_first'),
  name_ascending: t('ui.names_a_to_z'),
  name_descending: t('ui.names_z_to_a'),
}))
const editor = ref<Pick<HTMLDialogElement, 'open' | 'showModal' | 'close'> | null>(null),
  name = ref(''),
  email = ref(''),
  phone = ref(''),
  verified = ref(false),
  creationOpen = ref(false)

// 区分正在签发和已经返回但尚未确认保存的凭据，避免下一次操作覆盖明文
const credential = useOneTimeCredential()
const { secret: password, pending: uncollected, clear: clearPassword } = credential
const createdUID = ref('')
const origin = useListReturn('/admin/users')
watch(() => route.fullPath, origin.remember, { immediate: true })
onMounted(directory.start)

/** 按照给定的列对目录进行排序，并从第一页开始 */
function sortColumn(column: 'name' | 'registration') {
  filters.sort =
    column === 'name'
      ? nameOrder.value === 'ascending'
        ? 'name_descending'
        : 'name_ascending'
      : registrationOrder.value === 'descending'
        ? 'oldest'
        : 'newest'
  return directory.search()
}

/** 请求当前结果的编号页面 */
function jump() {
  const destination = jumpTo.value
  if (
    !Number.isInteger(destination) ||
    destination < 1 ||
    destination > totalPages.value ||
    destination === page.value
  ) {
    return
  }
  return directory.turn(destination - page.value)
}

/** 打开一个空白的账号创建表单 */
function open() {
  if (busy.value || uncollected.value) return
  name.value = ''
  email.value = ''
  phone.value = ''
  verified.value = false
  error.value = ''
  creationOpen.value = true
  editor.value?.showModal()
}
/** 关闭账号创建并移除任何待处理的身份验证操作 */
function closeCreation() {
  verification.clear()
  editor.value?.close()
  creationOpen.value = false
  name.value = ''
  email.value = ''
  phone.value = ''
  verified.value = false
}
/** 取消闲置的账号创建操作，但不保留未处理的请求 */
function cancelCreation() {
  if (!busy.value) closeCreation()
}
/** 在明确进行身份验证后创建已确认的账号 */
async function create() {
  if (busy.value || uncollected.value) return
  const body = {
    display_name: name.value,
    email: email.value,
    phone: phone.value,
    contacts_verified: verified.value,
  }
  await run(async () => {
    const r = await credential.issueAndCollect(
      () => sdk.call('postAdminUsers', { body }),
      (result) => result.initial_password,
    )
    if (!r) return
    createdUID.value = r.user.uid
    closeCreation()
    success.value = t('ui.user_created_save_the_initial_password_then_open_user_details')

    // 使用当前筛选器阅读第一页
    await directory.restart()
  })
}
const inviteEmail = ref(''),
  inviteName = ref('')
const invitationFeedback = useFeedback()
const invitationsOpen = ref(false)
const pendingInvitations = ref<{ restart: () => Promise<unknown> }>()
const invitationDraft = useFormDraft(() => ({
  email: inviteEmail.value,
  display_name: inviteName.value,
}))
invitationDraft.reset()

// 离开编辑页前检查草稿，存在未保存改动时交给用户决定
useUnsavedChangesGuard(() => invitationDraft.dirty.value)

/** 仅在邀请面板打开时加载待处理的邀请 */
function toggleInvitations(event: Event) {
  invitationsOpen.value = (event.currentTarget as HTMLDetailsElement).open
}

/** 发送用户邀请 */
async function invite() {
  await invitationFeedback.run(async () => {
    const submitted = invitationDraft.capture()
    await sdk.call('postAdminInvitations', { body: submitted })
    invitationDraft.accept(submitted, () => {
      inviteEmail.value = ''
      inviteName.value = ''
    })
    void pendingInvitations.value?.restart()
  }, t('ui.invitation_email_queued_the_account_is_created_after_email_verification'))
}
</script>
<template>
  <div>
    <PageHeading
      eyebrow="USER DIRECTORY"
      :title="t('ui.users')"
      :description="t('ui.view_profiles_and_manage_sign_in_security_and_application_access')"
    >
      <div class="flex flex-wrap gap-3">
        <NuxtLink to="/admin/deletion-requests" class="btn btn-outline">{{
          t('ui.account_deletion_review')
        }}</NuxtLink>
        <button type="button" class="btn btn-primary" :disabled="busy || uncollected" @click="open">
          <AppIcon name="plus" :size="17" />{{ t('ui.create_user') }}
        </button>
      </div>
    </PageHeading>
    <FormFeedback :error="creationOpen ? '' : error" :success="success" class="mb-5" />
    <details class="panel mb-6 p-5" @toggle="toggleInvitations">
      <summary class="cursor-pointer text-sm font-semibold">{{ t('ui.invite_by_email') }}</summary>
      <p class="muted my-4 text-xs">
        {{ t('ui.for_sites_with_public_registration_disabled_no_account_is_created') }}
      </p>
      <form class="field-grid grid gap-4 sm:grid-cols-3" @submit.prevent="invite">
        <label class="field"
          >{{ t('ui.email')
          }}<input
            v-model.trim="inviteEmail"
            class="input"
            type="email"
            required
            maxlength="254" /></label
        ><label class="field"
          >{{ t('ui.nickname')
          }}<input v-model.trim="inviteName" class="input" v-bind="displayNameLimit" /></label
        ><button
          type="submit"
          class="field-action btn btn-outline h-12 self-end"
          :disabled="invitationFeedback.busy.value"
        >
          {{ t('ui.send_invitation') }}
        </button>
      </form>
      <FormFeedback
        :error="invitationFeedback.error.value"
        :success="invitationFeedback.success.value"
        class="mt-4"
      />
      <AdminPendingInvitations v-if="invitationsOpen" ref="pendingInvitations" />
    </details>
    <OneTimeSecret
      :value="password"
      :title="t('ui.save_the_initial_password_now')"
      :hint="t('ui.the_password_is_shown_only_once_share_it_securely_with')"
      :label="t('ui.initial_password')"
      @acknowledged="clearPassword"
    />
    <NuxtLink
      v-if="password"
      :to="`/admin/users/${createdUID}`"
      class="mb-5 inline-block text-sm text-primary"
      >{{ t('ui.view_new_user_details') }}</NuxtLink
    >
    <section class="panel overflow-hidden" :aria-busy="directory.loading.value || undefined">
      <form class="flex flex-wrap items-end gap-3 p-5" @submit.prevent="directory.search">
        <label class="field min-w-48 grow"
          >{{ t('ui.search_users')
          }}<DirectorySearchInput
            v-model.trim="filters.q"
            class="input"
            :placeholder="t('ui.display_name_email_phone_or_uid')"
        /></label>
        <label class="field"
          >{{ t('ui.account_status')
          }}<select v-model="filters.disabled" class="select h-12" @change="directory.search">
            <option value="">{{ t('ui.all_statuses') }}</option>
            <option value="false">{{ t('ui.active') }}</option>
            <option value="true">{{ t('ui.disabled') }}</option>
          </select></label
        >
        <label class="field"
          >{{ t('ui.administrator_status')
          }}<select v-model="filters.admin" class="select h-12" @change="directory.search">
            <option value="">{{ t('ui.all_users') }}</option>
            <option value="true">{{ t('ui.system_administrator') }}</option>
            <option value="false">{{ t('ui.standard_user') }}</option>
          </select></label
        >
        <label class="field">
          {{ t('ui.sort_accounts') }}
          <select v-model="filters.sort" class="select h-12" @change="directory.search">
            <option :value="filters.sort === 'newest' ? 'newest' : ''">
              {{ sortLabels.newest }}
            </option>
            <option v-for="sort in sorts.slice(1)" :key="sort" :value="sort">
              {{ sortLabels[sort] }}
            </option>
          </select>
        </label>
        <label class="field">
          {{ t('ui.users_per_page') }}
          <select v-model="filters.page_size" class="select h-12" @change="directory.search">
            <option :value="filters.page_size === '25' ? '25' : ''">25</option>
            <option v-for="size in sizes.slice(1)" :key="size" :value="String(size)">
              {{ size }}
            </option>
          </select>
        </label>
        <button type="submit" class="btn btn-primary h-12" :disabled="directory.loading.value">
          {{ t('ui.search_2') }}
        </button>
        <button
          type="button"
          class="btn btn-ghost h-12"
          :disabled="directory.loading.value"
          @click="directory.clear"
        >
          {{ t('ui.clear_filters') }}
        </button>
      </form>
      <ReadState
        :loading="directory.loading.value"
        :loaded="directory.loaded.value"
        :error="directory.error.value"
        :empty="!users.length"
        :loading-text="t('ui.loading_users')"
        :empty-text="t('ui.no_matching_users')"
        @retry="directory.retry"
      >
        <p class="muted px-5 pb-4 text-xs">
          {{ t('ui.0_users_select_a_user_for_details', { 0: total.toLocaleString(locale) }) }}
        </p>
        <FormFeedback :error="batch.error.value" :success="batch.success.value" class="px-5" />
        <div v-if="selected.length" class="flex flex-wrap items-center gap-3 px-5 pb-4">
          <p class="text-xs">{{ t('ui.0_accounts_selected', { 0: selected.length }) }}</p>
          <button
            v-for="action in actions"
            :key="action"
            type="button"
            class="btn btn-outline btn-sm"
            :disabled="batch.busy.value || !batch.targets(action).length"
            @click="batch.execute(action)"
          >
            {{ batch.label(action) }}
          </button>
        </div>
        <div class="overflow-x-auto">
          <table class="data-table">
            <thead>
              <tr>
                <th scope="col">
                  <span class="sr-only">{{ t('ui.select_account') }}</span>
                </th>
                <th :aria-sort="nameOrder">
                  <button
                    type="button"
                    :disabled="directory.loading.value"
                    class="link"
                    @click="sortColumn('name')"
                  >
                    {{ t('ui.user') }}
                  </button>
                </th>
                <th>{{ t('ui.contacts') }}</th>
                <th>{{ t('ui.status_type') }}</th>
                <th>{{ t('ui.last_sign_in') }}</th>
                <th :aria-sort="registrationOrder">
                  <button
                    type="button"
                    :disabled="directory.loading.value"
                    class="link"
                    @click="sortColumn('registration')"
                  >
                    {{ t('ui.registered') }}
                  </button>
                </th>
                <th>{{ t('ui.actions') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="user in users" :key="user.uid">
                <td>
                  <input
                    v-if="batch.selectable(user)"
                    v-model="selected"
                    :value="user.uid"
                    :aria-label="t('ui.select_account_0', { 0: user.display_name || user.uid })"
                    :disabled="batch.busy.value"
                    class="checkbox checkbox-sm"
                    type="checkbox"
                  />
                </td>
                <td>
                  <NuxtLink
                    :to="`/admin/users/${user.uid}`"
                    class="flex items-center gap-3 text-primary hover:underline"
                  >
                    <AccountAvatar
                      :src="user.avatar_url"
                      :name="user.display_name"
                      class="h-9 w-9"
                    />
                    <span
                      ><span class="block whitespace-nowrap font-medium">{{
                        user.display_name || t('ui.no_display_name')
                      }}</span
                      ><span class="mono muted mt-1 block text-[10px]">{{ user.uid }}</span></span
                    ></NuxtLink
                  >
                </td>
                <td class="text-xs">
                  <p>{{ user.email || '—' }}</p>
                  <p v-if="user.phone" class="muted mt-1">{{ user.phone }}</p>
                </td>
                <td>
                  <span class="pill whitespace-nowrap" :class="user.disabled && 'pill-danger'">{{
                    user.disabled ? t('ui.disabled') : t('ui.active')
                  }}</span>
                  <p class="muted mt-1 text-[10px]">
                    {{ user.admin ? t('ui.system_administrator') : t('ui.standard_user') }}
                  </p>
                </td>
                <td class="muted whitespace-nowrap text-xs">
                  {{ displayDate(user.last_sign_in_at || undefined) }}
                </td>
                <td class="muted whitespace-nowrap text-xs">{{ displayDate(user.created_at) }}</td>
                <td>
                  <NuxtLink
                    :to="`/admin/users/${user.uid}`"
                    class="btn btn-ghost btn-xs whitespace-nowrap text-primary"
                    >{{ t('ui.view_details') }}</NuxtLink
                  >
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </ReadState>
      <PageControls
        class="border-t border-base-300"
        :page="page"
        :total="total"
        :previous="directory.hasPrevious.value"
        :next="directory.hasNext.value"
        :busy="directory.loading.value"
        :summary="t('ui.page_0_of_1', { 0: page, 1: totalPages })"
        @turn="directory.turn"
      />
      <form
        v-if="directory.loaded.value && totalPages > 1"
        class="flex items-end justify-end gap-2 p-5"
        @submit.prevent="jump"
      >
        <label class="field">
          {{ t('ui.page_number') }}
          <input
            v-model.number="jumpTo"
            type="number"
            class="input max-w-24"
            min="1"
            :max="totalPages"
            required
          />
        </label>
        <button type="submit" class="btn btn-outline h-12" :disabled="directory.loading.value">
          {{ t('ui.go_to_page') }}
        </button>
      </form>
    </section>
    <AppDialogue
      ref="editor"
      labelled-by="create-user-title"
      :blocked="busy"
      :dismiss="cancelCreation"
    >
      <div class="modal-box max-w-lg">
        <h2 id="create-user-title" class="mb-5 text-xl font-semibold">{{ t('ui.create_user') }}</h2>
        <form class="space-y-4" @submit.prevent="create">
          <label class="field"
            >{{ t('ui.nickname')
            }}<input v-model.trim="name" class="input" v-bind="displayNameLimit"
          /></label>
          <label class="field"
            >{{ t('ui.email')
            }}<input v-model.trim="email" class="input" type="email" maxlength="254"
          /></label>
          <label class="field"
            >{{ t('ui.phone_number')
            }}<input
              v-model.trim="phone"
              class="input"
              type="tel"
              placeholder="+8613800138000"
              maxlength="32"
            /><small>{{
              t('ui.provide_an_email_or_phone_number_or_both_phone_numbers')
            }}</small></label
          >
          <label class="flex items-start gap-3 text-sm"
            ><input
              v-model="verified"
              type="checkbox"
              class="checkbox checkbox-sm mt-0.5"
              required
            /><span>{{
              t('ui.i_have_verified_these_contacts_belong_to_this_user_they')
            }}</span></label
          >
          <p class="muted text-xs">
            {{ t('ui.an_initial_password_is_generated_new_users_have_no_administrator') }}
          </p>
          <FormFeedback :error="error" />
          <div class="flex justify-end gap-3">
            <button type="button" class="btn btn-ghost" :disabled="busy" @click="cancelCreation()">
              {{ t('ui.cancel') }}</button
            ><button type="submit" class="btn btn-primary" :disabled="busy">
              {{ t('ui.create_user') }}
            </button>
          </div>
        </form>
      </div>
    </AppDialogue>
  </div>
</template>
