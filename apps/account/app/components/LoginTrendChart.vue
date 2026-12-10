<script setup lang="ts">
import type { AdminStatistics } from '@cerunite/sdk/api'
/** 接收每日登录的账号数量，按最老日期排序 */
const props = defineProps<{ curve: AdminStatistics['overview']['curve'] }>()
const { locale, t } = useLocale()
const heading = useId()
const selected = ref<number | null>(null)
const ceiling = computed(() => Math.max(2, ...props.curve.map((point) => point.count)))
const points = computed(() =>
  props.curve.map((point, index) => ({
    ...point,
    x: 45 + (index * 900) / Math.max(1, props.curve.length - 1),
    y: 190 - (point.count / ceiling.value) * 155,
  })),
)
const line = computed(() => points.value.map((point) => `${point.x},${point.y}`).join(' '))
const area = computed(() => (points.value.length ? `45,190 ${line.value} 945,190` : ''))
const highlighted = computed(() => (selected.value === null ? null : points.value[selected.value]))
watch(
  () => props.curve,
  () => {
    selected.value = null
  },
)

/** 在界面语言中写入一定数量的账号 */
function count(value: number) {
  return value.toLocaleString(locale.value)
}

/** 突出显示图表首次受到关注的第一天 */
function selectFirst() {
  if (selected.value === null && points.value.length) selected.value = 0
}

/** 从单一的键盘焦点点开始，按时间顺序探索日期 */
function explore(event: KeyboardEvent) {
  const last = points.value.length - 1
  const current = selected.value ?? 0
  const days: Record<string, number> = {
    Home: 0,
    End: last,
    ArrowLeft: Math.max(0, current - 1),
    ArrowRight: Math.min(last, current + 1),
  }
  const next = days[event.key]
  if (last < 0 || next === undefined) return
  event.preventDefault()
  selected.value = next
}
</script>
<template>
  <div>
    <p :id="heading" class="muted mt-5 text-xs">
      {{ t('ui.sign_in_activity_over_30_days') }}
      <span class="ml-3 font-medium text-primary" role="status">
        {{
          highlighted ? t('ui.0_1_users', { 0: highlighted.date, 1: count(highlighted.count) }) : ''
        }}
      </span>
    </p>
    <svg
      viewBox="0 0 980 235"
      class="mt-2 block w-full"
      role="img"
      :aria-labelledby="heading"
      :tabindex="points.length ? 0 : undefined"
      @focus="selectFirst"
      @keydown="explore"
    >
      <g v-for="tick in [0, 0.5, 1]" :key="tick">
        <line
          x1="45"
          x2="945"
          :y1="190 - tick * 155"
          :y2="190 - tick * 155"
          stroke="currentColor"
          class="text-base-300"
        />
        <text
          x="32"
          :y="194 - tick * 155"
          text-anchor="end"
          font-size="11"
          fill="currentColor"
          class="text-base-content/60"
        >
          {{ count(Math.round(ceiling * tick)) }}
        </text>
      </g>
      <polygon :points="area" fill="currentColor" class="text-primary/10" />
      <polyline
        :points="line"
        fill="none"
        stroke="currentColor"
        stroke-width="2.5"
        stroke-linejoin="round"
        class="text-primary"
      />
      <g v-for="(point, index) in points" :key="point.date">
        <text
          v-if="index % 5 === 0 || index === points.length - 1"
          :x="point.x"
          y="219"
          text-anchor="middle"
          font-size="11"
          fill="currentColor"
          class="text-base-content/60"
        >
          {{ point.date.slice(5) }}
        </text>
        <circle
          :cx="point.x"
          :cy="point.y"
          :r="selected === index ? 5 : 2"
          fill="currentColor"
          class="text-primary"
        />
        <rect
          :x="point.x - 14"
          y="20"
          width="28"
          height="177"
          fill="transparent"
          @mouseenter="selected = index"
          @click="selected = index"
        >
          <title>{{ point.date }}: {{ point.count }}</title>
        </rect>
      </g>
    </svg>
    <details class="mt-2 text-xs">
      <summary class="cursor-pointer text-primary">{{ t('ui.view_daily_counts') }}</summary>
      <div class="mt-3 max-h-48 overflow-auto">
        <table class="table table-sm">
          <thead>
            <tr>
              <th>{{ t('ui.date') }}</th>
              <th>{{ t('ui.daily_active_users') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="point in points" :key="point.date">
              <td>{{ point.date }}</td>
              <td>{{ count(point.count) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </details>
  </div>
</template>
