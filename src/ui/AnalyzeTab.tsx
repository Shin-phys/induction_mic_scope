// 解析：記録した波形を拡大して見る。いちばん大きい山と谷、符号が変わる時刻を自動で読む
import { useEffect, useMemo, useRef, useState } from 'react'
import { toCsv } from '../core/csv'
import { median, movingAverage, robustSd } from '../core/filters'
import { findPulse } from '../core/pulse'
import { encodeWav } from '../core/wav'
import { RecList } from './RecList'
import { WaveView, zoomView, type Marker, type View } from './WaveView'
import { Btn, Card, Segmented, Toggle, fmt, signed } from './common'
import { useKeys, useWide } from './hooks'
import type { Rec } from './types'

type Props = {
  recs: Rec[]
  selected: number | null
  onSelect: (id: number) => void
  onMemo: (id: number, memo: string) => void
  onDelete: (id: number) => void
  smoothMs: number
  onSmoothMs: (v: number) => void
  invert: boolean
  onInvert: (v: boolean) => void
  onImport: (f: File) => void
  importError: string | null
  threshold: number
}

function download(name: string, blob: Blob) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 2000)
}

export function AnalyzeTab(p: Props) {
  const wide = useWide()
  const rec = p.recs.find((r) => r.id === p.selected) ?? null
  const fileRef = useRef<HTMLInputElement>(null)
  const [yMode, setYMode] = useState<'auto' | 'full'>('auto')
  const [view, setView] = useState<View>({ t0: 0, t1: 1 })

  const dur = rec ? rec.data.length / rec.sampleRate : 1
  // 直流分を除き、必要なら符号を反転した波形
  const data = useMemo(() => {
    if (!rec) return new Float32Array(0)
    const b = median(rec.data)
    const s = p.invert ? -1 : 1
    return Float32Array.from(rec.data, (v) => s * (v - b))
  }, [rec, p.invert])
  const smoothN = rec ? Math.max(1, Math.round((p.smoothMs / 1000) * rec.sampleRate)) : 1
  const smooth = useMemo(() => (rec && p.smoothMs > 0 ? movingAverage(data, smoothN) : null), [rec, data, smoothN, p.smoothMs])
  const ref = smooth ?? data
  const pulse = useMemo(() => (rec ? findPulse(ref) : null), [rec, ref])
  const noise = useMemo(() => (rec ? robustSd(ref) : 0), [rec, ref])

  const fitPulse = () => {
    if (!rec || !pulse) return
    const a = Math.min(pulse.maxAt, pulse.minAt) / rec.sampleRate
    const b = Math.max(pulse.maxAt, pulse.minAt) / rec.sampleRate
    const pad = Math.max(0.015, (b - a) * 1.5)
    setView({ t0: Math.max(0, a - pad), t1: Math.min(dur, b + pad) })
  }
  // 記録を選び直したら、パルスのまわりを表示する
  useEffect(() => {
    if (!rec) return
    setView({ t0: 0, t1: dur })
    // パルスに合わせるのは次の描画で（pulse が新しい記録のものになってから）
  }, [rec?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  const fitted = useRef<number | null>(null)
  useEffect(() => {
    if (rec && pulse && fitted.current !== rec.id) {
      fitted.current = rec.id
      fitPulse()
    }
  })

  useKeys({
    '+': () => setView((v) => zoomView(v, 0.5, dur)),
    '=': () => setView((v) => zoomView(v, 0.5, dur)),
    '-': () => setView((v) => zoomView(v, 2, dur)),
    '0': () => setView({ t0: 0, t1: dur }),
    i: () => p.onInvert(!p.invert),
  })

  const ms = (i: number) => (rec ? (i / rec.sampleRate) * 1000 : 0)
  const markers: Marker[] = []
  if (rec && pulse) {
    markers.push({ t: pulse.maxAt / rec.sampleRate, label: '山', color: '#d55e00' })
    markers.push({ t: pulse.minAt / rec.sampleRate, label: '谷', color: '#0072b2' })
    if (pulse.zeroAt !== null) markers.push({ t: pulse.zeroAt / rec.sampleRate, label: '0', color: '#111827', dashed: true })
  }
  if (rec && rec.triggerAt !== null) markers.push({ t: rec.triggerAt / rec.sampleRate, label: 'トリガー', color: '#b45309', dashed: true })

  const baseName = rec ? `coil_${rec.name.replace(/\s+/g, '')}` : 'coil'

  return (
    <div className="flex flex-col gap-3">
      <Card className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="flex-1 font-bold">{rec ? `${rec.name}${rec.memo ? `（${rec.memo}）` : ''}` : '波形'}</h2>
          <input
            ref={fileRef}
            type="file"
            accept=".wav,.csv,.txt,audio/wav,text/csv"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) p.onImport(f)
              e.target.value = ''
            }}
          />
          <Btn onClick={() => fileRef.current?.click()}>ファイルを読み込む（WAV・CSV）</Btn>
        </div>
        {p.importError && <p className="rounded-lg bg-red-50 p-2 text-sm text-red-800">{p.importError}</p>}
        {!rec ? (
          <p className="text-sm text-slate-600">「記録」タブで記録するか、WAV や CSV（Audio-Spectrum の書き出しなど）を読み込むと、ここに波形が出ます。</p>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span>平滑化</span>
              <Segmented
                label="平滑化（移動平均の幅）"
                value={String(p.smoothMs)}
                options={[
                  ['0', 'なし'],
                  ['0.5', '0.5 ms'],
                  ['1', '1 ms'],
                  ['2', '2 ms'],
                  ['5', '5 ms'],
                  ['10', '10 ms'],
                  ['20', '20 ms'],
                ]}
                onChange={(v) => p.onSmoothMs(Number(v))}
              />
              <Toggle on={p.invert} onClick={() => p.onInvert(!p.invert)} title="I キー">
                符号を反転
              </Toggle>
              <Segmented
                label="縦軸"
                value={yMode}
                options={[
                  ['auto', '縦：自動'],
                  ['full', '縦：±1'],
                ]}
                onChange={setYMode}
              />
            </div>
            <div className="overflow-hidden rounded-xl border border-slate-200">
              <WaveView
                data={data}
                smooth={smooth}
                sampleRate={rec.sampleRate}
                view={view}
                onView={setView}
                yMode={yMode}
                markers={markers}
                threshold={rec.kind === 'trigger' ? p.threshold : null}
                height={wide ? 340 : 240}
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Btn onClick={fitPulse} disabled={!pulse}>
                パルスに合わせる
              </Btn>
              <Btn onClick={() => setView((v) => zoomView(v, 0.5, dur))}>拡大 ＋</Btn>
              <Btn onClick={() => setView((v) => zoomView(v, 2, dur))}>縮小 −</Btn>
              <Btn onClick={() => setView({ t0: 0, t1: dur })}>全体</Btn>
              <span className="text-xs text-slate-500">ホイールで拡大・縮小、ドラッグで移動、ダブルクリックで全体</span>
            </div>
            {pulse && (
              <table className="self-start text-sm tabular-nums">
                <tbody>
                  <tr>
                    <td className="pr-4 text-slate-600">正の山</td>
                    <td>
                      <b className="text-emf">{signed(pulse.max, 4)}</b>（{fmt(ms(pulse.maxAt), 1)} ms）
                    </td>
                  </tr>
                  <tr>
                    <td className="pr-4 text-slate-600">負の谷</td>
                    <td>
                      <b className="text-pos">{signed(pulse.min, 4)}</b>（{fmt(ms(pulse.minAt), 1)} ms）
                    </td>
                  </tr>
                  <tr>
                    <td className="pr-4 text-slate-600">山と谷の間隔</td>
                    <td>{fmt(Math.abs(ms(pulse.maxAt) - ms(pulse.minAt)), 1)} ms</td>
                  </tr>
                  {pulse.zeroAt !== null && (
                    <tr>
                      <td className="pr-4 text-slate-600">符号が変わる時刻</td>
                      <td>{fmt(ms(pulse.zeroAt), 2)} ms（磁石がコイルの中心を通る時刻の目安）</td>
                    </tr>
                  )}
                  <tr>
                    <td className="pr-4 text-slate-600">雑音の幅</td>
                    <td>
                      {fmt(noise, 4)}（山・谷の大きいほうは雑音の約 {fmt(Math.max(pulse.max, -pulse.min) / Math.max(noise, 1e-9), 0)} 倍）
                    </td>
                  </tr>
                </tbody>
              </table>
            )}
            <p className="text-xs text-slate-500">値は入力いっぱいを 1 とした相対値で、ボルトではありません。端末によって符号が逆になることがあるので、必要なら「符号を反転」を使います。</p>
            <div className="flex flex-wrap gap-2">
              <Btn onClick={() => download(`${baseName}.csv`, new Blob([toCsv({ sampleRate: rec.sampleRate, data }, smooth ?? undefined, rec.memo)], { type: 'text/csv' }))}>CSV で保存</Btn>
              <Btn onClick={() => download(`${baseName}.wav`, new Blob([encodeWav({ sampleRate: rec.sampleRate, data })], { type: 'audio/wav' }))}>WAV で保存</Btn>
            </div>
          </>
        )}
      </Card>
      <Card>
        <h2 className="mb-2 font-bold">記録の一覧</h2>
        <RecList recs={p.recs} selected={p.selected} onSelect={p.onSelect} onMemo={p.onMemo} onDelete={p.onDelete} />
      </Card>
    </div>
  )
}
