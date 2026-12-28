// いまの入力：直近 2 秒の波形と、レベルメーター。毎フレーム Canvas に直接描く
import { useEffect, useRef, type RefObject } from 'react'
import type { Engine } from '../audio/engine'
import { movingAverage } from '../core/filters'

type Props = {
  engine: RefObject<Engine | null>
  /** トリガーのしきい値（±の線）。null なら描かない */
  threshold: number | null
  /** 平滑化の幅（標本の数）：細い線で重ねる */
  smooth: number
  height: number
  /** 縦軸の範囲（±） */
  range: number
}

const SEC = 2
const FONT = '"BIZ UDPGothic", "Hiragino Sans", "Noto Sans JP", sans-serif'

export function LiveScope(p: Props) {
  const cv = useRef<HTMLCanvasElement>(null)
  const props = useRef(p)
  props.current = p

  useEffect(() => {
    let raf = 0
    const draw = () => {
      raf = requestAnimationFrame(draw)
      const c = cv.current
      const eng = props.current.engine.current
      if (!c) return
      const w = c.clientWidth
      const h = props.current.height
      const dpr = Math.min(3, window.devicePixelRatio || 1)
      if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
        c.width = Math.round(w * dpr)
        c.height = Math.round(h * dpr)
      }
      const g = c.getContext('2d')!
      g.setTransform(dpr, 0, 0, dpr, 0, 0)
      g.fillStyle = '#0f172a'
      g.fillRect(0, 0, w, h)
      const range = props.current.range
      const meterW = 34
      const pw = w - meterW - 8
      const py = (v: number) => h / 2 - (v / range) * (h / 2 - 6)
      g.strokeStyle = '#334155'
      g.beginPath()
      g.moveTo(0, py(0) + 0.5)
      g.lineTo(pw, py(0) + 0.5)
      g.stroke()
      g.font = `11px ${FONT}`
      g.fillStyle = '#94a3b8'
      g.textBaseline = 'top'
      g.fillText(`±${range}`, 4, 4)
      g.textBaseline = 'bottom'
      g.fillText(`直近 ${SEC} 秒`, 4, h - 4)
      if (!eng) return
      const data = eng.recent(SEC)
      const n = data.length
      if (n) {
        // 1ピクセルごとの最大・最小の帯
        const per = Math.round(SEC * eng.sampleRate) / pw
        const off = Math.round(SEC * eng.sampleRate) - n
        g.fillStyle = '#64748b'
        for (let x = 0; x < pw; x++) {
          const a = Math.floor(x * per) - off
          const b = Math.floor((x + 1) * per) - off
          if (b <= 0) continue
          let mn = Infinity
          let mx = -Infinity
          for (let i = Math.max(0, a); i < Math.min(n, b); i++) {
            if (data[i] < mn) mn = data[i]
            if (data[i] > mx) mx = data[i]
          }
          if (mn <= mx) g.fillRect(x, py(mx), 1, Math.max(1, py(mn) - py(mx)))
        }
        // 平滑化した線
        const sm = movingAverage(data, props.current.smooth)
        g.strokeStyle = '#fb923c'
        g.lineWidth = 1.5
        g.beginPath()
        for (let x = 0; x < pw; x++) {
          const i = Math.min(n - 1, Math.max(0, Math.floor((x + 0.5) * per) - off))
          if (x === 0) g.moveTo(x, py(sm[i]))
          else g.lineTo(x, py(sm[i]))
        }
        g.stroke()
      }
      const thr = props.current.threshold
      if (thr) {
        g.strokeStyle = '#fbbf24'
        g.setLineDash([6, 4])
        for (const s of [1, -1]) {
          g.beginPath()
          g.moveTo(0, py(s * thr))
          g.lineTo(pw, py(s * thr))
          g.stroke()
        }
        g.setLineDash([])
      }
      // レベルメーター（最大の絶対値、入力いっぱいが上端）
      const lv = Math.min(1, eng.peak)
      const mx0 = w - meterW
      g.fillStyle = '#1e293b'
      g.fillRect(mx0, 4, meterW - 4, h - 8)
      g.fillStyle = lv > 0.98 ? '#ef4444' : lv > 0.7 ? '#f59e0b' : '#22c55e'
      const lh = Math.max(1, (h - 8) * Math.sqrt(lv))
      g.fillRect(mx0, h - 4 - lh, meterW - 4, lh)
    }
    raf = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(raf)
  }, [])

  return <canvas ref={cv} role="img" aria-label="いまの入力の波形とレベル" style={{ width: '100%', height: p.height }} />
}
