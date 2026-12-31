<script setup lang="ts">
// cspell:ignore color
const { t } = useLocale()
const { branding, name: brand, tagline } = useBranding()
const { data: publicConfig } = usePublicConfig()
const root = ref<HTMLElement | null>(null)
const glowGrid = ref<HTMLElement | null>(null)
const canvas = ref<HTMLCanvasElement | null>(null)
const hasCustomLogo = computed(() =>
  Boolean(branding.value.brand_logo_light_url || branding.value.brand_logo_url),
)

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
let desktopQuery: MediaQueryList | null = null
let motionQuery: MediaQueryList | null = null
let onDesktopChange: ((event: MediaQueryListEvent) => void) | null = null
let onMotionChange: ((event: MediaQueryListEvent) => void) | null = null
let cachedRect: DOMRect | null = null
let reduceMotion = false
let desktop = false

/** 更新画布所在容器的矩形缓存，避免指针移动时高频触发回流 */
function updateRect() {
  cachedRect = root.value ? root.value.getBoundingClientRect() : null
}

/** 读取设备宽度与减弱动画偏好，后续监听器沿用这两条条件 */
function observeMotion() {
  motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)')
  desktopQuery = window.matchMedia('(min-width: 1024px)')
  reduceMotion = motionQuery.matches
  desktop = desktopQuery.matches
}

onMounted(() => {
  const el = root.value
  const cv = canvas.value
  if (!el || !cv) return
  const cx = cv.getContext('2d')
  if (!cx) return

  observeMotion()
  const cell = 40
  const dpr = Math.min(2, window.devicePixelRatio || 1)
  const palette = ['45,212,191', '56,189,248', '110,231,183']
  let width = 620
  let height = 960
  let beams: Beam[] = []
  let acc = 0
  let last = 0
  let visible = true

  /** 停止动画，保留画布上的最后一帧 */
  function stop() {
    if (raf) {
      cancelAnimationFrame(raf)
      raf = 0
    }
  }

  /** 同步像素密度，小屏幕不分配画布缓冲区 */
  function size() {
    if (!el || !cv || !cx) return
    updateRect()
    if (!desktop || !cachedRect) {
      cv.width = 0
      cv.height = 0
      return
    }
    width = Math.max(300, Math.round(cachedRect.width))
    height = Math.max(400, Math.round(cachedRect.height))
    cv.width = width * dpr
    cv.height = height * dpr
    cx.setTransform(dpr, 0, 0, dpr, 0, 0)
  }

  /** 随机选择网格线和光束方向 */
  function spawn() {
    const v = Math.random() < 0.5
    const maxLines = Math.max(2, Math.floor((v ? width : height) / cell) - 1)
    const line = (1 + Math.floor(Math.random() * maxLines)) * cell - 1
    const dir = Math.random() < 0.5 ? 1 : -1
    const colour = palette[Math.floor(Math.random() * palette.length)] ?? '45,212,191'
    beams.push({
      v,
      l: line,
      p: dir > 0 ? -80 : (v ? height : width) + 80,
      d: dir,
      sp: 110 + Math.random() * 80,
      len: 70 + Math.random() * 60,
      c: colour,
    })
  }

  /** 绘制光束渐变和前端的亮点 */
  function draw() {
    if (!cx || !desktop) return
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

      // 光点的阴影只作用于本次填充
      cx.fillStyle = `rgba(${b.c},1)`
      cx.shadowColor = `rgba(${b.c},1)`
      cx.shadowBlur = 8
      cx.beginPath()
      cx.arc(x1 + 0.5, y1 + 0.5, 1.8, 0, 6.2832)
      cx.fill()
      cx.shadowBlur = 0
    }
  }

  /** 按经过的时间移动光束并淘汰移出画面的光束 */
  function frame(now: number) {
    raf = 0
    if (!el?.isConnected || !visible || !desktop || reduceMotion) return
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

  /** 根据可见性、视口宽度和减弱动画偏好启停绘制 */
  function run() {
    if (!desktop || reduceMotion || !visible) {
      stop()
      if (reduceMotion) cx?.clearRect(0, 0, width, height)
      return
    }
    if (!beams.length) {
      for (let i = 0; i < 4; i++) {
        spawn()
        const current = beams[i]
        if (current) current.p = (current.v ? height : width) * (0.2 + i * 0.18)
      }
      draw()
    }
    if (!raf) {
      last = performance.now()
      raf = requestAnimationFrame(frame)
    }
  }

  /** 观察容器尺寸和可见性，离开视口时暂停绘制 */
  function observePanel(element: HTMLElement) {
    // 在挂载期监听媒体条件和可见区域变化
    onDesktopChange = (event: MediaQueryListEvent) => {
      desktop = event.matches
      size()
      run()
    }
    onMotionChange = (event: MediaQueryListEvent) => {
      reduceMotion = event.matches
      run()
    }

    desktopQuery?.addEventListener('change', onDesktopChange)
    motionQuery?.addEventListener('change', onMotionChange)
    window.addEventListener('scroll', updateRect, { passive: true })

    size()
    if ('ResizeObserver' in window) {
      resizeObserver = new ResizeObserver(size)
      resizeObserver.observe(element)
    }
    if ('IntersectionObserver' in window) {
      intersectionObserver = new IntersectionObserver((entries) => {
        visible = Boolean(entries[0]?.isIntersecting)
        run()
      })
      intersectionObserver.observe(element)
    }
  }

  observePanel(el)
  run()
})

onBeforeUnmount(() => {
  if (raf) {
    cancelAnimationFrame(raf)
    raf = 0
  }
  resizeObserver?.disconnect()
  intersectionObserver?.disconnect()
  if (onDesktopChange) desktopQuery?.removeEventListener('change', onDesktopChange)
  if (onMotionChange) motionQuery?.removeEventListener('change', onMotionChange)
  window.removeEventListener('scroll', updateRect)
})

/** 在桌面端指针移动时点亮局部网格，仅更新网格覆层变量避免整棵子树样式重算 */
function onPointerMove(event: PointerEvent) {
  const grid = glowGrid.value
  if (!grid || !desktop || reduceMotion) return
  if (!cachedRect) updateRect()
  if (!cachedRect) return
  grid.style.setProperty('--mx', `${Math.round(event.clientX - cachedRect.left)}px`)
  grid.style.setProperty('--my', `${Math.round(event.clientY - cachedRect.top)}px`)
}

/** 指针离开时收起聚光灯效果 */
function onPointerLeave() {
  const grid = glowGrid.value
  if (!grid) return
  grid.style.setProperty('--mx', '-240px')
  grid.style.setProperty('--my', '-240px')
}
</script>
<template>
  <aside
    ref="root"
    class="ux u226"
    :aria-label="brand"
    @pointermove="onPointerMove"
    @pointerleave="onPointerLeave"
  >
    <div class="u226-bg" aria-hidden="true">
      <div class="u226-gd" />
      <div ref="glowGrid" class="u226-gl hidden lg:block" />
      <div class="u226-beam-static hidden lg:block">
        <div class="u226-beam-h" style="top: 159px; left: 120px" />
        <div class="u226-beam-v" style="top: 280px; left: 439px" />
        <div class="u226-beam-h" style="top: 679px; left: 240px; opacity: 0.7" />
      </div>
      <canvas ref="canvas" class="u226-cv hidden lg:block" />
      <div class="u226-glow" />
    </div>

    <div class="relative z-[2] flex min-w-0 items-center gap-3 pr-24 lg:pr-0">
      <BrandMark light />
      <div v-if="!hasCustomLogo" class="min-w-0">
        <div
          class="truncate text-sm font-bold tracking-tight text-white lg:text-[15.5px]"
          translate="no"
        >
          {{ brand }}
        </div>
        <div class="truncate text-xs text-[#e2f7f7]/75">
          {{ tagline || t('ui.your_identity_connected') }}
        </div>
      </div>
    </div>

    <div class="relative z-[2] hidden max-w-[410px] lg:block">
      <p class="text-[34px] font-bold leading-[1.18] tracking-[-0.035em] text-[#f4fafa]">
        {{ t('ui.auth_hero_headline') }}
      </p>
      <p class="mt-4 text-[14.5px] leading-[1.68] text-[#daf2f2]/80">
        {{ t('ui.auth_hero_subtitle', { 0: brand }) }}
      </p>
      <div
        class="mt-8 flex flex-wrap gap-6 border-t border-white/10 pt-6 text-[12.5px] text-[#daf2f2]/80"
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

    <div
      class="relative z-[2] hidden items-center justify-between gap-4 text-xs text-[#daf2f2]/75 lg:flex"
    >
      <span>{{ t('ui.powered_by_cerunite') }}</span>
      <div v-if="publicConfig?.terms_url || publicConfig?.privacy_url" class="flex gap-4">
        <a
          v-if="publicConfig.terms_url"
          :href="publicConfig.terms_url"
          target="_blank"
          rel="noopener noreferrer"
          class="text-[#daf2f2]/85 transition hover:text-white"
        >
          {{ t('ui.terms_of_service') }}
        </a>
        <a
          v-if="publicConfig.privacy_url"
          :href="publicConfig.privacy_url"
          target="_blank"
          rel="noopener noreferrer"
          class="text-[#daf2f2]/85 transition hover:text-white"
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
  width: 100%;
  padding: 16px 20px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.08);
  background: #071f21;
  color: #f2fafa;
  --ux-accent: #80d4c8;
}
.u226 :deep(:focus-visible) {
  outline-color: #80d4c8;
}
.u226-bg {
  position: absolute;
  inset: 0;
  overflow: hidden;
  pointer-events: none;
}
@media (min-width: 1024px) {
  .u226 {
    min-height: 100vh;
    min-height: 100dvh;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    padding: 42px 52px;
    border-bottom: 0;
    border-right: 1px solid rgba(255, 255, 255, 0.06);
  }
}
.u226-gd,
.u226-gl {
  position: absolute;
  inset: 0;
  background-image:
    linear-gradient(rgba(255, 255, 255, 0.06) 1px, transparent 1px),
    linear-gradient(90deg, rgba(255, 255, 255, 0.06) 1px, transparent 1px);
  background-size: 28px 28px;
  background-position: -1px -1px;
  pointer-events: none;
}
@media (min-width: 1024px) {
  .u226-gd,
  .u226-gl {
    background-size: 40px 40px;
  }
}
.u226-gd {
  -webkit-mask-image: radial-gradient(85% 75% at 45% 48%, #000, transparent);
  mask-image: radial-gradient(85% 75% at 45% 48%, #000, transparent);
}
.u226-gl {
  --mx: -240px;
  --my: -240px;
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
</style>
