// 解析：記録した波形を拡大して見る。いちばん大きい山と谷、符号が変わる時刻を自動で読む。
// ②：∫V dt のグラフと山の面積、2本のカーソル、電源の雑音（50／60 Hz）の除去、ハイパスの補正（試験的）
import { useEffect, useMemo, useRef, useState } from 'react'
import { toCsv } from '../core/csv'
import { median, movingAverage, robustSd } from '../core/filters'
import { cumInt, hpCorrect, lobeAt, removeHum } from '../core/process'
import { findPulse } from '../core/pulse'
import { encodeWav } from '../core/wav'
import { RecList } from './RecList'
import { CURSOR_COLOR, WaveView, zoomView, type Cursors, type Marker, type View } from './WaveView'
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
  hum: Hum
  onHum: (v: Hum) => void
  hpOn: boolean
  onHpOn: (v: boolean) => void
  tauMs: number
  onTauMs: (v: number) => void
}

export type Hum = 'off' | '50' | '60'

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

  const [cur, setCur] = useState<Cursors>({ a: null, b: null })
  const [active, setActive] = useState<'a' | 'b'>('a')
  const plotsRef = useRef<HTMLDivElement>(null)

  const dur = rec ? rec.data.length / rec.sampleRate : 1
  const sr = rec?.sampleRate ?? 48000
  // 直流分を除き、必要なら符号を反転した波形
  const base = useMemo(() => {
    if (!rec) return new Float32Array(0)
    const b = median(rec.data)
    const s = p.invert ? -1 : 1
    return Float32Array.from(rec.data, (v) => s * (v - b))
  }, [rec, p.invert])
  // 電源の雑音を除く → ハイパスを補正する
  const dehum = useMemo(() => (rec && p.hum !== 'off' ? removeHum(base, rec.sampleRate, p.hum === '50' ? 50 : 60) : base), [rec, base, p.hum])
  const data = useMemo(() => (rec && p.hpOn ? hpCorrect(dehum, rec.sampleRate, p.tauMs / 1000) : dehum), [rec, dehum, p.hpOn, p.tauMs])
  const integ = useMemo(() => (rec ? cumInt(data, rec.sampleRate) : new Float64Array(0)), [rec, data])
  // 積分は、表示範囲の左端を 0 として描く（長い記録では、わずかな片寄りが積み重なって全体がずれるため）
  const i0 = Math.max(0, Math.min(integ.length - 1, Math.floor(view.t0 * sr)))
  const integF = useMemo(() => {
    const c = integ[i0] ?? 0
    return Float32Array.from(integ, (v) => v - c)
  }, [integ, i0])
  const smoothN = rec ? Math.max(1, Math.round((p.smoothMs / 1000) * rec.sampleRate)) : 1
  const smooth = useMemo(() => (rec && p.smoothMs > 0 ? movingAverage(data, smoothN) : null), [rec, data, smoothN, p.smoothMs])
  const ref = smooth ?? data
  const pulse = useMemo(() => (rec ? findPulse(ref) : null), [rec, ref])
  const noise = useMemo(() => (rec ? robustSd(ref) : 0), [rec, ref])
  const lobes = useMemo(() => (rec && pulse ? { pos: lobeAt(ref, sr, pulse.maxAt), neg: lobeAt(ref, sr, pulse.minAt) } : null), [rec, pulse, ref, sr])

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
    setCur({ a: null, b: null })
    setActive('a')
    // パルスに合わせるのは次の描画で（pulse が新しい記録のものになってから）
  }, [rec?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  const fitted = useRef<number | null>(null)
  useEffect(() => {
    if (rec && pulse && fitted.current !== rec.id) {
      fitted.current = rec.id
      fitPulse()
    }
  })

  // タップしたところに、次のカーソル（A → B → A …）を置く
  const placeCursor = (t: number) => {
    setCur((c) => ({ ...c, [active]: t }))
    setActive(active === 'a' ? 'b' : 'a')
  }
  const last: 'a' | 'b' = active === 'a' ? 'b' : 'a'
  const nudge = (k: number) => {
    const step = (view.t1 - view.t0) / 200
    setCur((c) => {
      const t = c[last]
      return t == null ? c : { ...c, [last]: Math.max(0, Math.min(dur, t + k * step)) }
    })
  }

  useKeys({
    ArrowLeft: () => nudge(-1),
    ArrowRight: () => nudge(1),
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
  const idx = (t: number) => Math.max(0, Math.min(data.length - 1, Math.round(t * sr)))
  const valAt = (t: number) => ref[idx(t)]
  const procNote = [p.hum !== 'off' ? `${p.hum}Hz除去` : '', p.hpOn ? `ハイパス補正 τ=${fmt(p.tauMs, p.tauMs < 10 ? 1 : 0)}ms` : ''].filter(Boolean).join('・')

  // 2つのグラフを縦に並べて PNG にする
  const savePng = () => {
    const cvs = Array.from(plotsRef.current?.querySelectorAll('canvas') ?? [])
    if (!cvs.length || !rec) return
    const head = 28
    const W = Math.max(...cvs.map((c) => c.width))
    const H = cvs.reduce((s, c) => s + c.height, 0) + head * 2
    const out = document.createElement('canvas')
    out.width = W
    out.height = H
    const g = out.getContext('2d')!
    g.fillStyle = '#fff'
    g.fillRect(0, 0, W, H)
    g.fillStyle = '#111827'
    g.font = `bold ${head}px sans-serif`
    g.textBaseline = 'middle'
    g.fillText(`${rec.name}${rec.memo ? `（${rec.memo}）` : ''}${procNote ? ` ／ ${procNote}` : ''}`, 16, head)
    let y = head * 2
    for (const c of cvs) {
      g.drawImage(c, 0, y)
      y += c.height
    }
    out.toBlob((b) => b && download(`${baseName}.png`, b), 'image/png')
  }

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
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span>電源の雑音</span>
              <Segmented
                label="電源の雑音（50／60 Hz）を除く"
                value={p.hum}
                options={[
                  ['off', 'そのまま'],
                  ['50', '50 Hz を除く'],
                  ['60', '60 Hz を除く'],
                ]}
                onChange={p.onHum}
              />
              <Toggle on={p.hpOn} onClick={() => p.onHpOn(!p.hpOn)}>
                ハイパスの補正（試験的）
              </Toggle>
              {p.hpOn && (
                <label className="flex min-w-48 flex-1 flex-col">
                  <span className="flex justify-between gap-2 text-slate-700">
                    <span>時定数 τ</span>
                    <b className="tabular-nums">{fmt(p.tauMs, p.tauMs < 10 ? 1 : 0)} ms</b>
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={3}
                    step={0.01}
                    value={Math.log10(p.tauMs)}
                    onChange={(e) => p.onTauMs(Number((10 ** Number(e.target.value)).toPrecision(2)))}
                    aria-label="ハイパスの時定数 τ（ミリ秒、対数目盛り）"
                    className="h-9 accent-[#0072b2]"
                  />
                </label>
              )}
            </div>
            {p.hpOn && (
              <p className="rounded-lg bg-amber-50 p-2 text-xs text-amber-900">
                マイク入力は、ゆっくりした変化を弱めます（1次のハイパスとみなし、x = y + (1/τ)∫y dt で戻します）。τ を動かして、山のあとの波形が 0 に戻り、下の ∫V dt
                が平らになるところを探してください。τ を短くしすぎると、波形がゆがみます。
              </p>
            )}
            <div ref={plotsRef} className="flex flex-col gap-1">
              <div className="overflow-hidden rounded-xl border border-slate-200">
                <WaveView
                  data={data}
                  smooth={smooth}
                  sampleRate={rec.sampleRate}
                  view={view}
                  onView={setView}
                  yMode={yMode}
                  markers={markers}
                  threshold={rec.kind === 'trigger' && !p.hpOn && p.hum === 'off' ? p.threshold : null}
                  height={wide ? 340 : 240}
                  yLabel="V（相対値）"
                  cursors={cur}
                  onTap={placeCursor}
                  onCursor={(k, t) => setCur((c) => ({ ...c, [k]: t }))}
                />
              </div>
              <div className="overflow-hidden rounded-xl border border-slate-200">
                <WaveView
                  data={integF}
                  smooth={null}
                  sampleRate={rec.sampleRate}
                  view={view}
                  onView={setView}
                  yMode="auto"
                  markers={markers.filter((m) => m.label !== 'トリガー')}
                  height={wide ? 200 : 150}
                  color="#7c3aed"
                  yLabel="∫V dt"
                  ariaLabel="起電力の積分"
                  cursors={cur}
                  onTap={placeCursor}
                  onCursor={(k, t) => setCur((c) => ({ ...c, [k]: t }))}
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Btn onClick={fitPulse} disabled={!pulse}>
                パルスに合わせる
              </Btn>
              <Btn onClick={() => setView((v) => zoomView(v, 0.5, dur))}>拡大 ＋</Btn>
              <Btn onClick={() => setView((v) => zoomView(v, 2, dur))}>縮小 −</Btn>
              <Btn onClick={() => setView({ t0: 0, t1: dur })}>全体</Btn>
              <span className="text-xs text-slate-500">ホイールで拡大・縮小、ドラッグで移動。グラフをタップするとカーソル A・B を交互に置き、つかんで動かせます（← → でも動く）</span>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="font-bold" style={{ color: CURSOR_COLOR[active] }}>
                次に置くのは {active.toUpperCase()}
              </span>
              <Btn onClick={() => setCur({ a: view.t0 + (view.t1 - view.t0) / 3, b: view.t0 + ((view.t1 - view.t0) * 2) / 3 })}>カーソルを表示範囲に置く</Btn>
              <Btn
                onClick={() => {
                  setCur({ a: null, b: null })
                  setActive('a')
                }}
                disabled={cur.a == null && cur.b == null}
              >
                カーソルを消す
              </Btn>
            </div>
            {(cur.a != null || cur.b != null) && (
              <table className="self-start text-sm tabular-nums">
                <tbody>
                  {(['a', 'b'] as const).map((k) =>
                    cur[k] == null ? null : (
                      <tr key={k}>
                        <td className="pr-4 font-bold" style={{ color: CURSOR_COLOR[k] }}>
                          カーソル {k.toUpperCase()}
                        </td>
                        <td>
                          {fmt(cur[k]! * 1000, 2)} ms　V = {signed(valAt(cur[k]!), 4)}
                        </td>
                      </tr>
                    ),
                  )}
                  {cur.a != null && cur.b != null && (
                    <>
                      <tr>
                        <td className="pr-4 text-slate-600">B − A</td>
                        <td>
                          Δt = <b>{fmt((cur.b - cur.a) * 1000, 2)} ms</b>　ΔV = {signed(valAt(cur.b) - valAt(cur.a), 4)}
                        </td>
                      </tr>
                      <tr>
                        <td className="pr-4 text-slate-600">A から B までの面積</td>
                        <td>
                          <b>{signed(integ[idx(cur.b)] - integ[idx(cur.a)], 4)}</b>（相対値×ms）
                        </td>
                      </tr>
                    </>
                  )}
                </tbody>
              </table>
            )}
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
                  {lobes && (
                    <>
                      <tr>
                        <td className="pr-4 text-slate-600">正の山の面積</td>
                        <td>
                          <b className="text-emf">{signed(lobes.pos.area, 4)}</b>（相対値×ms、{fmt(ms(lobes.pos.from), 1)}〜{fmt(ms(lobes.pos.to), 1)} ms）
                        </td>
                      </tr>
                      <tr>
                        <td className="pr-4 text-slate-600">負の谷の面積</td>
                        <td>
                          <b className="text-pos">{signed(lobes.neg.area, 4)}</b>（相対値×ms、{fmt(ms(lobes.neg.from), 1)}〜{fmt(ms(lobes.neg.to), 1)} ms）
                        </td>
                      </tr>
                      <tr>
                        <td className="pr-4 text-slate-600">面積の比（負 ÷ 正）</td>
                        <td>{fmt(Math.abs(lobes.neg.area) / Math.max(Math.abs(lobes.pos.area), 1e-12), 2)}（通り抜けたなら 1 に近いはず）</td>
                      </tr>
                    </>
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
            <p className="text-xs text-slate-500">
              値は入力いっぱいを 1 とした相対値で、ボルトではありません。端末によって符号が逆になることがあるので、必要なら「符号を反転」を使います。∫V dt は、磁束の変化 ΔΦ に −N
              をかけたものに比例します。山の面積は、山（谷）を符号が変わるところまで広げて求めます（平滑化した波形で計算）。
            </p>
            <div className="flex flex-wrap gap-2">
              <Btn
                onClick={() =>
                  download(
                    `${baseName}.csv`,
                    new Blob([toCsv({ sampleRate: rec.sampleRate, data }, smooth ?? undefined, [rec.memo, procNote].filter(Boolean).join(' / '), integ)], { type: 'text/csv' }),
                  )
                }
              >
                CSV で保存
              </Btn>
              <Btn onClick={() => download(`${baseName}.wav`, new Blob([encodeWav({ sampleRate: rec.sampleRate, data })], { type: 'audio/wav' }))}>WAV で保存</Btn>
              <Btn onClick={savePng}>画像（PNG）で保存</Btn>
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
