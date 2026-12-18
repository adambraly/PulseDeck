import type { Model, Point } from './engine.ts'
import { useEffect, useRef } from 'react'
import { peakVacuum, inches, zone } from './pressure.ts'
import { duration, intensity, locate, sample, type Plan } from './engine.ts'
export const accents = ['#ff675f', '#a692ff', '#f66bba', '#4fd5cd', '#709bff', '#ffae64']
const palette = [
  ['#ff274c', '#ff7858', '#ffa079', '#ff436b', '#da408d'],
  ['#6831eb', '#9780ff', '#d2aeff', '#8a76ff', '#4732f4'],
  ['#de2998', '#ff5c9a', '#ffc0eb', '#c74eea', '#7e43e3'],
  ['#0daac3', '#26e2c4', '#abeed9', '#58c4df', '#116584'],
  ['#4554ff', '#728aff', '#accdff', '#54bff5', '#5762ff'],
  ['#f55d37', '#f69b47', '#ffdf85', '#fc7f43', '#ff4b43'],
]
export function Logo() {
  return (
    <svg width="36" height="36" viewBox="0 0 36 36" aria-hidden="true">
      <defs>
        <linearGradient id="pulse" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="36" y2="24">
          <stop stopColor="#ff9052" />
          <stop offset="1" stopColor="#ff4166" />
        </linearGradient>
      </defs>
      <g stroke="url(#pulse)" strokeWidth="4.1" strokeLinecap="round">
        {[4, 9, 15, 11, 6, 3].map((n, i) => (
          <path key={i} d={'M' + (3 + i * 6) + ' ' + (18 - n) + 'v' + 2 * n} />
        ))}
      </g>
    </svg>
  )
}
// Draw a family of phase-shifted curves at native resolution. The canvas is decorative.
export function Ribbon({
  theme = 0,
  animate = false,
  small = false,
}: {
  theme?: number
  animate?: boolean
  small?: boolean
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const el = ref.current!,
      ctx = el.getContext('2d')!
    let raf = 0,
      last = -100
    const colors = palette[theme % 6] || palette[0]
    function draw(t: number) {
      if (animate) raf = requestAnimationFrame(draw)
      if (t - last < 42 && t !== 0) return
      last = t
      const scale = Math.min(2, window.devicePixelRatio),
        w = el.clientWidth,
        h = el.clientHeight
      if (!w || !h) return
      if (el.width !== Math.round(w * scale) || el.height !== Math.round(h * scale)) {
        el.width = Math.round(w * scale)
        el.height = Math.round(h * scale)
      }
      ctx.setTransform(scale, 0, 0, scale, 0, 0)
      ctx.clearRect(0, 0, w, h)
      const g = ctx.createLinearGradient(0, h * 0.7, w, h * 0.3)
      colors.forEach((c, i) => g.addColorStop(i / 4, c))
      ctx.strokeStyle = g
      const time = animate ? t / 2300 : 0
      const phi = theme * 0.83
      const path = (u: number, layer: number) => {
        ctx.beginPath()
        for (let x = 0; x <= w + 3; x += small ? 1.5 : 2.6) {
          const q = x / w,
            env = 0.13 + 0.94 * Math.exp(-((q - 0.7) ** 2) / 0.1)
          const a = q * 10.3 + phi + Math.sin(time) * 0.5,
            b = u * 2 - 1
          const base =
            layer === 0
              ? Math.sin(a - 2.3 + 1.25 * b) * 0.75 +
                Math.sin(q * 19 - 5 + phi + 0.72 * b + Math.sin(time * 0.7) * 0.42) * 0.29 +
                b * 0.34
              : Math.sin(a + 1.45 - b * 0.92 + Math.sin(time)) * 0.49 +
                Math.cos(q * 17.7 + phi + b * 1.3) * 0.34 +
                0.2 * b
          const y = h * (0.5 + (small ? 0.28 : 0.304) * env * base + 0.03 * Math.cos(q * 10 + b))
          if (x === 0) ctx.moveTo(x, y)
          else ctx.lineTo(x, y)
        }
        ctx.stroke()
      }
      ctx.globalCompositeOperation = 'lighter'
      for (let layer = 1; layer >= 0; layer--) {
        ctx.lineWidth = small ? 9 : 24
        ctx.globalAlpha = layer ? 0.013 : 0.024
        for (let i = 0; i < 12; i++) path(i / 11, layer)
        const lines = small ? 26 : 66
        for (let i = 0; i < lines; i++) {
          const f = i / (lines - 1)
          ctx.globalAlpha = (layer ? 0.31 : 0.72) * (0.45 + 0.55 * Math.pow(Math.cos(f * 3.14), 2))
          ctx.lineWidth = small ? 0.65 : 0.82
          path(f, layer)
        }
        ctx.lineWidth = small ? 1 : 1.45
        ctx.globalAlpha = layer ? 0.39 : 0.91
        path(0, layer)
        path(1, layer)
      }
      ctx.globalCompositeOperation = 'source-over'
      ctx.globalAlpha = 1
    }
    const resize = new ResizeObserver(() => {
      cancelAnimationFrame(raf)
      draw(0)
    })
    resize.observe(el)
    return () => {
      resize.disconnect()
      cancelAnimationFrame(raf)
    }
  }, [theme, animate, small])
  return <canvas className="ribbon" aria-hidden="true" ref={ref} />
}
export function Graph({
  plan,
  at = 0,
  cap = 100,
  speedTrack,
  rateUnit = 6,
}: {
  plan: Plan
  at?: number
  cap?: number
  speedTrack?: Point[]
  rateUnit?: number
}) {
  const total = duration(plan) || 1
  const scale = plan.pump ? Math.max(0.01, peakVacuum(plan)) : cap
  const samples = speedTrack ? 320 : 160
  const bars = Array.from({ length: samples }, (_, i) => {
    const t = (total * i) / samples,
      { s, index, start } = locate(plan, t)
    const amount = speedTrack
      ? (sample(speedTrack, t).velocity * 100) / (rateUnit * scale)
      : plan.points
        ? sample(plan.points, t).pos
        : intensity(
            s,
            (t - start) / Math.max(1, s.secs * 1000),
            plan.glideRules?.minSpeed ?? plan.ultraRules?.minSpeed,
          ) * (plan.pump || s.fixedSpeed ? 100 / scale : 1)
    const y = Math.min(94, Math.max(2, amount * 0.86))
    return (
      <rect
        key={i}
        x={(800 * i) / samples}
        width={480 / samples}
        rx={240 / samples}
        y={96 - y}
        height={y}
        fill={
          s.shape === 'Break'
            ? '#626675'
            : plan.pump
              ? 'var(--zone-' + zone(inches(s.level)) + ')'
              : accents[index % 6]
        }
        opacity=".85"
      />
    )
  })
  return (
    <svg className="graph" viewBox="0 0 800 100" preserveAspectRatio="none">
      {bars}
      {!speedTrack && (
        <path d={'M' + (800 * at) / total + ' 0v100'} stroke="white" strokeWidth="2" />
      )}
    </svg>
  )
}

export function DeviceArt({ model }: { model: Model }) {
  return <img className={'device-photo ' + model} src={'./' + model + '.webp'} alt="" />
}
