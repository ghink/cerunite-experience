<!-- Lucian UX/UI Prompt #226 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#226 -->
<script setup lang="ts">
/** 选择全屏分栏背景或移动端紧凑顶部横幅 */
const props = withDefaults(defineProps<{ compact?: boolean }>(), { compact: false })
const { t } = useLocale()
const { name: brand, tagline } = useBranding()
const { data: publicConfig } = usePublicConfig()
const root = ref<HTMLElement | null>(null)
const canvas = ref<HTMLCanvasElement | null>(null)

interface Beam {
  v: boolean
  l: number
  p: number
  d: number
  sp: number
  len: number
  c: string
}

let raf = 0
let resizeObserver: ResizeObserver | null = null
let intersectionObserver: IntersectionObserver | null = null

onMounted(() => {
  if (props.compact) return
  const el = root.value
  const cv = canvas.value
  if (!el || !cv) return
  const cx = cv.getContext('2d')
  if (!cx) return
  const rm =
    typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const cell = 40
  const dpr = Math.min(2, window.devicePixelRatio || 1)
  const palette = ['45,212,191', '56,189,248', '110,231,183']
  let width = 620
  let height = 960
  let beams: Beam[] = []
  let acc = 0
  let last = 0
  let visible = true

  function size() {
    if (!el || !cv || !cx) return
    const rect = el.getBoundingClientRect()
    width = Math.max(300, Math.round(rect.width))
    height = Math.max(400, Math.round(rect.height))
    cv.width = width * dpr
    cv.height = height * dpr
    cx.setTransform(dpr, 0, 0, dpr, 0, 0)
  }

  function spawn() {
    const v = Math.random() < 0.5
    const maxLines = Math.max(2, Math.floor((v ? width : height) / cell) - 1)
    const line = (1 + Math.floor(Math.random() * maxLines)) * cell - 1
    const dir = Math.random() < 0.5 ? 1 : -1
    const color = palette[Math.floor(Math.random() * palette.length)] ?? '45,212,191'
    beams.push({
      v,
      l: line,
      p: dir > 0 ? -80 : (v ? height : width) + 80,
      d: dir,
      sp: 110 + Math.random() * 80,
      len: 70 + Math.random() * 60,
      c: color,
    })
  }

  function draw() {
    if (!cx) return
    cx.clearRect(0, 0, width, height)
    for (const b of beams) {
      const x0 = b.v ? b.l : b.p - b.d * b.len
      const y0 = b.v ? b.p - b.d * b.len : b.l
      const x1 = b.v ? b.l : b.p
      const y1 = b.v ? b.p : b.l
      const grad = cx.createLinearGradient(x0, y0, x1, y1)
      grad.addColorStop(0, `rgba(${b.c},0)`)
      grad.addColorStop(1, `rgba(${b.c},.9)`)
      cx.strokeStyle = grad
      cx.lineWidth = 1.6
      cx.beginPath()
      cx.moveTo(x0 + 0.5, y0 + 0.5)
      cx.lineTo(x1 + 0.5, y1 + 0.5)
      cx.stroke()
      cx.fillStyle = `rgba(${b.c},1)`
      cx.shadowColor = `rgba(${b.c},1)`
      cx.shadowBlur = 8
      cx.beginPath()
      cx.arc(x1 + 0.5, y1 + 0.5, 1.8, 0, 6.2832)
      cx.fill()
      cx.shadowBlur = 0
    }
  }

  function frame(now: number) {
    raf = 0
    if (!el?.isConnected || !visible) return
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000))
    last = now
    acc += dt
    if (acc > 0.5 && beams.length < 8) {
      acc = 0
      spawn()
    }
    for (const b of beams) b.p += b.d * b.sp * dt
    beams = beams.filter((b) => {
      const lim = (b.v ? height : width) + 90
      return b.d > 0 ? b.p < lim : b.p > -90
    })
    draw()
    raf = requestAnimationFrame(frame)
  }

  function run() {
    if (!raf && visible && !rm) {
      last = performance.now()
      raf = requestAnimationFrame(frame)
    }
  }

  size()
  if ('ResizeObserver' in window) {
    resizeObserver = new ResizeObserver(size)
    resizeObserver.observe(el)
  }
  if ('IntersectionObserver' in window) {
    intersectionObserver = new IntersectionObserver((entries) => {
      visible = Boolean(entries[0]?.isIntersecting)
      run()
    })
    intersectionObserver.observe(el)
  }
  if (!rm) {
    for (let i = 0; i < 4; i++) {
      spawn()
      const current = beams[i]
      if (current) current.p = (current.v ? height : width) * (0.2 + i * 0.18)
    }
    draw()
    run()
  }
})

onBeforeUnmount(() => {
  if (raf) cancelAnimationFrame(raf)
  resizeObserver?.disconnect()
  intersectionObserver?.disconnect()
})

/** 在桌面端指针移动时点亮局部网格 */
function onPointerMove(event: PointerEvent) {
  const el = root.value
  if (!el || props.compact) return
  const rect = el.getBoundingClientRect()
  el.style.setProperty('--mx', `${Math.round(event.clientX - rect.left)}px`)
  el.style.setProperty('--my', `${Math.round(event.clientY - rect.top)}px`)
}

/** 指针离开时收起聚光灯效果 */
function onPointerLeave() {
  const el = root.value
  if (!el || props.compact) return
  el.style.setProperty('--mx', '-240px')
  el.style.setProperty('--my', '-240px')
}
</script>
<template>
  <header v-if="compact" class="ux u226 u226-compact">
    <div class="u226-gd" aria-hidden="true" />
    <div class="u226-glow" aria-hidden="true" />
    <div class="relative z-[2] flex items-center justify-between gap-3">
      <div class="flex min-w-0 items-center gap-2.5">
        <BrandMark light />
        <div class="min-w-0">
          <div class="truncate text-sm font-semibold text-white" translate="no">{{ brand }}</div>
          <div class="truncate text-[11px] text-[#daf2f2]/70">
            {{ tagline || t('ui.your_identity_connected') }}
          </div>
        </div>
      </div>
      <div class="flex shrink-0 items-center gap-1 text-[#e2f7f7]">
        <ThemeSelect />
        <LanguageSelect />
      </div>
    </div>
  </header>
  <aside
    v-else
    ref="root"
    class="ux u226 u226-desktop"
    :aria-label="brand"
    @pointermove="onPointerMove"
    @pointerleave="onPointerLeave"
  >
    <div class="u226-gd" aria-hidden="true" />
    <div class="u226-gl" aria-hidden="true" />
    <div class="u226-beam-static" aria-hidden="true">
      <div class="u226-beam-h" style="top: 159px; left: 120px" />
      <div class="u226-beam-v" style="top: 280px; left: 439px" />
      <div class="u226-beam-h" style="top: 679px; left: 240px; opacity: 0.7" />
    </div>
    <canvas ref="canvas" class="u226-cv" aria-hidden="true" />
    <div class="u226-glow" aria-hidden="true" />

    <div class="relative z-[2] flex items-center gap-3">
      <BrandMark light />
      <div class="min-w-0">
        <div class="truncate text-[15.5px] font-bold tracking-tight text-white" translate="no">
          {{ brand }}
        </div>
        <div class="truncate text-xs text-[#e2f7f7]/65">
          {{ tagline || t('ui.your_identity_connected') }}
        </div>
      </div>
    </div>

    <div class="relative z-[2] max-w-[410px]">
      <h2 class="text-[34px] font-bold leading-[1.18] tracking-[-0.035em] text-[#f4fafa]">
        {{ t('ui.auth_hero_headline') }}
      </h2>
      <p class="mt-4 text-[14.5px] leading-[1.68] text-[#daf2f2]/75">
        {{ t('ui.auth_hero_subtitle', { 0: brand }) }}
      </p>
      <div
        class="mt-8 flex flex-wrap gap-6 border-t border-white/10 pt-6 text-[12.5px] text-[#daf2f2]/75"
      >
        <div class="flex items-center gap-2">
          <AppIcon name="shield" :size="15" class="text-[#5eead4]" />
          <span>{{ t('ui.auth_hero_feature_passkey') }}</span>
        </div>
        <div class="flex items-center gap-2">
          <AppIcon name="lock" :size="15" class="text-[#5eead4]" />
          <span>{{ t('ui.auth_hero_feature_devices') }}</span>
        </div>
      </div>
    </div>

    <div class="relative z-[2] flex items-center justify-between gap-4 text-xs text-[#daf2f2]/55">
      <span>{{ t('ui.powered_by_cerunite') }}</span>
      <div v-if="publicConfig?.terms_url || publicConfig?.privacy_url" class="flex gap-4">
        <a
          v-if="publicConfig.terms_url"
          :href="publicConfig.terms_url"
          target="_blank"
          rel="noopener noreferrer"
          class="text-[#daf2f2]/70 hover:text-white"
        >
          {{ t('ui.terms_of_service') }}
        </a>
        <a
          v-if="publicConfig.privacy_url"
          :href="publicConfig.privacy_url"
          target="_blank"
          rel="noopener noreferrer"
          class="text-[#daf2f2]/70 hover:text-white"
        >
          {{ t('ui.privacy_policy') }}
        </a>
      </div>
    </div>
  </aside>
</template>
<style scoped>
.u226 {
  position: relative;
  overflow: hidden;
  background: #071f21;
  color: #f2fafa;
  --mx: -240px;
  --my: -240px;
}
.u226-desktop {
  width: 100%;
  min-height: 100vh;
  min-height: 100dvh;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  padding: 42px 52px;
  border-right: 1px solid rgba(255, 255, 255, 0.06);
}
.u226-compact {
  padding: 16px 20px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.08);
}
.u226-gd,
.u226-gl {
  position: absolute;
  inset: 0;
  background-image:
    linear-gradient(rgba(255, 255, 255, 0.06) 1px, transparent 1px),
    linear-gradient(90deg, rgba(255, 255, 255, 0.06) 1px, transparent 1px);
  background-size: 40px 40px;
  background-position: -1px -1px;
  pointer-events: none;
}
.u226-compact .u226-gd {
  background-size: 28px 28px;
}
.u226-gd {
  -webkit-mask-image: radial-gradient(85% 75% at 45% 48%, #000, transparent);
  mask-image: radial-gradient(85% 75% at 45% 48%, #000, transparent);
}
.u226-gl {
  background-image:
    linear-gradient(rgba(45, 212, 191, 0.55) 1px, transparent 1px),
    linear-gradient(90deg, rgba(45, 212, 191, 0.55) 1px, transparent 1px);
  -webkit-mask-image: radial-gradient(120px 120px at var(--mx) var(--my), #000, transparent);
  mask-image: radial-gradient(120px 120px at var(--mx) var(--my), #000, transparent);
  transition: opacity 0.4s;
}
.u226-cv {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
}
.u226-glow {
  position: absolute;
  left: 36%;
  top: 42%;
  width: 420px;
  height: 320px;
  margin: -160px 0 0 -210px;
  border-radius: 50%;
  background: radial-gradient(closest-side, rgba(20, 139, 142, 0.34), transparent);
  filter: blur(18px);
  pointer-events: none;
}
.u226-beam-static {
  position: absolute;
  inset: 0;
  pointer-events: none;
  overflow: hidden;
}
.u226-beam-h {
  position: absolute;
  height: 1.5px;
  width: 120px;
  background: linear-gradient(90deg, transparent, rgba(45, 212, 191, 0.9));
  border-radius: 2px;
}
.u226-beam-h::after {
  content: '';
  position: absolute;
  right: 0;
  top: -1.5px;
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: #5eead4;
  box-shadow: 0 0 10px #2dd4bf;
}
.u226-beam-v {
  position: absolute;
  width: 1.5px;
  height: 110px;
  background: linear-gradient(180deg, transparent, rgba(125, 211, 252, 0.85));
  border-radius: 2px;
}
.u226-beam-v::after {
  content: '';
  position: absolute;
  bottom: 0;
  left: -1.5px;
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: #7dd3fc;
  box-shadow: 0 0 10px #38bdf8;
}
.u226-compact :deep(.btn-ghost) {
  color: rgba(226, 247, 247, 0.88);
}
.u226-compact :deep(.btn-ghost:hover) {
  background: rgba(255, 255, 255, 0.12);
  color: #ffffff;
}
</style>
