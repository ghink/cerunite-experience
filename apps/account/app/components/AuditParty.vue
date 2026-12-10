<script setup lang="ts">
import type { AuditEvent } from '@cerunite/sdk/api'
import { auditActor } from '~/utils/auditRecords'
/** 接收记录名称的标识符，并判断该操作者是该记录的类型还是该记录的对象 */
const props = defineProps<{
  value: string
  actor?: boolean
  kind?: AuditEvent['target'] | undefined
}>()
const { t } = useLocale()
const text = useAuditText()

/** 描述执行该操作的主体 */
function performer() {
  const actor = auditActor(props.value)
  if (actor.kind === 'user') return { text: actor.id, to: `/admin/users/${actor.id}`, mono: true }
  if (actor.kind === 'credential')
    return {
      text: t('ui.management_credential_0', { 0: actor.id }),
      to: '/admin/credentials',
      mono: false,
    }
  if (actor.kind === 'platform')
    return { text: t('ui.0_platform', { 0: text.platformName(actor.id) }), to: '', mono: false }
  return { text: t('ui.anonymous_system'), to: '', mono: false }
}

/** 描述了执行该操作所针对的资源 */
function object() {
  const value = props.value
  if (props.kind === 'instance') return { text: t('ui.this_instance'), to: '', mono: false }
  if (!value) return { text: '—', to: '', mono: false }
  if (props.kind === 'user') return { text: value, to: `/admin/users/${value}`, mono: true }
  if (props.kind === 'application')
    return { text: value, to: `/admin/clients/${encodeURIComponent(value)}`, mono: true }
  if (props.kind === 'invitation')
    return { text: value.replace(/^email:/, ''), to: '', mono: false }
  return { text: value, to: '', mono: true }
}

const party = computed(() => (props.actor ? performer() : object()))
</script>
<template>
  <NuxtLink
    v-if="party.to"
    :to="party.to"
    class="text-xs text-primary hover:underline"
    :class="party.mono && 'mono'"
    >{{ party.text }}</NuxtLink
  >
  <span v-else class="text-xs" :class="party.mono && 'mono'">{{ party.text }}</span>
</template>
