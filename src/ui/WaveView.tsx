// 記録した波形のグラフ（Canvas）。ホイールで拡大・縮小、ドラッグで移動、ダブルクリックで全体
import { useEffect, useLayoutEffect, useRef, useState } from 'react'

export type View = { t0: number; t1: number }
export type Marker = { t: number; label: string; color: string; dashed?: boolean }

type Props = {
  data: Float32Array
  smooth: Float32Array | null
  sampleRate: number
  view: View
  onView: (v: View) => void
  /** 縦軸：見えている範囲に合わせる／入力いっぱい（±1） */
  yMode: 'auto' | 'full'
  markers?: Marker[]
  /** トリガーのしきい値の線（±） */
  threshold?: number | null
  height: number
}

const FONT = '"BIZ UDPGothic", "Hiragino Sans", "Noto Sans JP", sans-serif'
const ML = 56
const MR = 12
const MT = 10
const MB = 24

function niceStep(span: number, target: number) {
  const raw = span / target
  const e = Math.floor(Math.log10(raw))
  const m = raw / 10 ** e
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * 10 ** e
}
const tick = (v: number) => String(Number(v.toPrecision(6))).replace('-', '−')

export function WaveView(p: Props) {
  const wrap = useRef<HTMLDivElement>(null)
  const cv = useRef<HTMLCanvasElement>(null)
  const drag = useRef<{ x: number; v: View } | null>(null)
  const [w, setW] = useState(0)
  const dur = p.data.length / p.sampleRate

  useEffect(() => {
    const el = wrap.current
    if (!el) return
    const ro = new ResizeObserver(() => setW(Math.round(el.clientWidth)))
    ro.observe(el)
    setW(Math.round(el.clientWidth))
    return () => ro.disconnect()
  }, [])

  const h = p.height
  const pw = Math.max(1, w - ML - MR)
  const { t0, t1 } = p.view
  const px = (t: number) => ML + ((t - t0) / (t1 - t0)) * pw

  // 見えている範囲の縦の大きさ
  const i0 = Math.max(0, Math.floor(t0 * p.sampleRate))
  const i1 = Math.min(p.data.length, Math.ceil(t1 * p.sampleRate) + 1)
  let lim = 1
  if (p.yMode === 'auto') {
    let m = 0
    for (let i = i0; i < i1; i++) m = Math.max(m, Math.abs(p.data[i]))
    if (p.threshold) m = Math.max(m, p.threshold)
    lim = Math.max(m * 1.15, 1e-4)
  }
  const py = (v: number) => MT + ((lim - v) / (2 * lim)) * (h - MT - MB)

  useLayoutEffect(() => {
    const c = cv.current
    if (!c || w <= 0) return
    const dpr = Math.min(3, window.devicePixelRatio || 1)
    c.width = Math.round(w * dpr)
    c.height = Math.round(h * dpr)
    const g = c.getContext('2d')!
    g.setTransform(dpr, 0, 0, dpr, 0, 0)
    g.fillStyle = '#fff'
    g.fillRect(0, 0, w, h)
    g.font = `11px ${FONT}`
    g.textBaseline = 'middle'

    // 方眼と目盛り（時刻は ms）
    const span = (t1 - t0) * 1000
    const st = niceStep(span, Math.max(3, pw / 90))
    for (let k = Math.ceil((t0 * 1000) / st); k * st <= t1 * 1000 + 1e-9; k++) {
      const x = px((k * st) / 1000)
      g.strokeStyle = '#e5e9ee'
      g.beginPath()
      g.moveTo(x + 0.5, MT)
      g.lineTo(x + 0.5, h - MB)
      g.stroke()
      g.fillStyle = '#475569'
      g.textAlign = 'center'
      g.fillText(tick(k * st), x, h - MB + 12)
    }
    const sy = niceStep(2 * lim, 6)
    for (let k = Math.ceil(-lim / sy); k * sy <= lim + 1e-12; k++) {
      const y = py(k * sy)
      g.strokeStyle = k === 0 ? '#64748b' : '#e5e9ee'
      g.lineWidth = k === 0 ? 1.2 : 1
      g.beginPath()
      g.moveTo(ML, y + 0.5)
      g.lineTo(w - MR, y + 0.5)
      g.stroke()
      g.lineWidth = 1
      g.fillStyle = '#475569'
      g.textAlign = 'right'
      g.fillText(tick(k * sy), ML - 6, y)
    }
    g.strokeStyle = '#334155'
    g.strokeRect(ML + 0.5, MT + 0.5, pw - 1, h - MT - MB - 1)
    g.fillStyle = '#64748b'
    g.textAlign = 'right'
    g.fillText('t〔ms〕', w - MR - 4, h - MB - 9)

    g.save()
    g.beginPath()
    g.rect(ML, MT, pw, h - MT - MB)
    g.clip()

    // しきい値
    if (p.threshold) {
      g.strokeStyle = '#e69f00'
      g.setLineDash([6, 4])
      for (const s of [1, -1]) {
        g.beginPath()
        g.moveTo(ML, py(s * p.threshold))
        g.lineTo(w - MR, py(s * p.threshold))
        g.stroke()
      }
      g.setLineDash([])
    }

    // 生の波形：1ピクセルあたりの標本が多ければ、最大と最小の帯で描く
    const per = (i1 - i0) / pw
    g.strokeStyle = '#9aa5b1'
    g.fillStyle = '#c3cad3'
    if (per > 2) {
      for (let x = 0; x < pw; x++) {
        const a = i0 + Math.floor(x * per)
        const b = Math.min(i1, i0 + Math.floor((x + 1) * per))
        let mn = Infinity
        let mx = -Infinity
        for (let i = a; i < b; i++) {
          const v = p.data[i]
          if (v < mn) mn = v
          if (v > mx) mx = v
        }
        if (mn <= mx) g.fillRect(ML + x, py(mx), 1, Math.max(1, py(mn) - py(mx)))
      }
    } else {
      g.lineWidth = 1
      g.beginPath()
      for (let i = i0; i < i1; i++) {
        const x = px(i / p.sampleRate)
        if (i === i0) g.moveTo(x, py(p.data[i]))
        else g.lineTo(x, py(p.data[i]))
      }
      g.stroke()
    }

    // 平滑化した波形
    if (p.smooth) {
      g.strokeStyle = '#d55e00'
      g.lineWidth = 2
      g.lineJoin = 'round'
      g.beginPath()
      const stride = Math.max(1, Math.floor(per / 2))
      for (let i = i0; i < i1; i += stride) {
        const x = px(i / p.sampleRate)
        if (i === i0) g.moveTo(x, py(p.smooth[i]))
        else g.lineTo(x, py(p.smooth[i]))
      }
      g.stroke()
    }

    // 印
    g.font = `bold 11px ${FONT}`
    for (const m of p.markers ?? []) {
      if (m.t < t0 || m.t > t1) continue
      const x = px(m.t)
      g.strokeStyle = m.color
      g.lineWidth = 1.5
      g.setLineDash(m.dashed ? [4, 3] : [])
      g.beginPath()
      g.moveTo(x, MT)
      g.lineTo(x, h - MB)
      g.stroke()
      g.setLineDash([])
      g.fillStyle = m.color
      g.textAlign = 'left'
      g.fillText(m.label, x + 4, MT + 10)
    }
    g.restore()
  })

  // ---- 拡大・移動 ----
  const clampView = (a: number, b: number): View => {
    const minSpan = (2 / p.sampleRate) * 50
    let span = Math.min(dur, Math.max(minSpan, b - a))
    let s = Math.max(0, Math.min(dur - span, a))
    if (span >= dur) {
      s = 0
      span = dur
    }
    return { t0: s, t1: s + span }
  }
  const tAt = (clientX: number) => {
    const r = cv.current!.getBoundingClientRect()
    return t0 + ((clientX - r.left - ML) / pw) * (t1 - t0)
  }
  useEffect(() => {
    const c = cv.current
    if (!c) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const f = Math.exp(e.deltaY * 0.0015)
      const tc = tAt(e.clientX)
      p.onView(clampView(tc - (tc - t0) * f, tc + (t1 - tc) * f))
    }
    c.addEventListener('wheel', onWheel, { passive: false })
    return () => c.removeEventListener('wheel', onWheel)
  })

  return (
    <div ref={wrap} className="w-full">
      <canvas
        ref={cv}
        role="img"
        aria-label="記録した波形"
        style={{ width: '100%', height: h }}
        className="wave-surface cursor-grab"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          drag.current = { x: e.clientX, v: p.view }
        }}
        onPointerMove={(e) => {
          const d = drag.current
          if (!d) return
          const dt = ((e.clientX - d.x) / pw) * (d.v.t1 - d.v.t0)
          p.onView(clampView(d.v.t0 - dt, d.v.t1 - dt))
        }}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
        onDoubleClick={() => p.onView({ t0: 0, t1: dur })}
      />
    </div>
  )
}

/** 拡大・縮小（中心を保つ） */
export function zoomView(v: View, f: number, dur: number): View {
  const c = (v.t0 + v.t1) / 2
  const span = Math.min(dur, Math.max(0.002, (v.t1 - v.t0) * f))
  const s = Math.max(0, Math.min(dur - span, c - span / 2))
  return { t0: s, t1: s + span }
}
