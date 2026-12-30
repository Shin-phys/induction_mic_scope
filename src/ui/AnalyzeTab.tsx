// 解析：記録した波形を拡大して見る。いちばん大きい山と谷、符号が変わる時刻を自動で読む。
// ②：∫V dt のグラフと山の面積、2本のカーソル、電源の雑音（50／60 Hz）の除去、ハイパスの補正（試験的）
import { useEffect, useMemo, useRef, useState } from 'react'
import { toCsv } from '../core/csv'
import { median, movingAverage, robustSd } from '../core/filters'
import { findEvents, fitGravity } from '../core/events'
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
  onClearAll: () => void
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
  // 拡大した表示の履歴（「戻す」用）
  const [hist, setHist] = useState<View[]>([])
  const zoomTo = (v: View) => {
    setHist((h) => [...h, view].slice(-30))
    setView(v)
  }
  const back = () => {
    setHist((h) => {
      if (!h.length) return h
      setView(h[h.length - 1])
      return h.slice(0, -1)
    })
  }
  const [dragMode, setDragMode] = useState<'zoom' | 'pan'>('zoom')
  // 表示するもの（シンプルに見たいときに消せる）
  const [show, setShow] = useState({ marks: true, trigger: true, raw: true, cursors: true, integral: true })
  const toggle = (k: keyof typeof show) => setShow((s) => ({ ...s, [k]: !s[k] }))
  const allOff = !show.marks && !show.trigger && !show.raw && !show.cursors && !show.integral
  // 山ごとの通過時刻と g
  const [frac, setFrac] = useState(0.25)
  const [dCm, setDCm] = useState('')
  const [hCm, setHCm] = useState('')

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
  const events = useMemo(() => (rec ? findEvents(ref, sr, frac) : []), [rec, ref, sr, frac])
  // 計算に使わない山（底で跳ね返った、拾い上げたなど）の番号
  const [skip, setSkip] = useState<Set<number>>(new Set())
  useEffect(() => setSkip(new Set()), [events.length, rec?.id])
  const used = events.map((_, k) => k).filter((k) => !skip.has(k))
  const times = used.map((k) => events[k].zeroAt / sr)
  const dNum = Number(dCm) / 100
  const hNum = hCm.trim() === '' ? null : Number(hCm) / 100
  const gfit = used.length >= 2 && dNum > 0 && (hNum === null || hNum >= 0) ? fitGravity(times, dNum, hNum) : null
  const lobes = useMemo(() => (rec && pulse ? { pos: lobeAt(ref, sr, pulse.maxAt), neg: lobeAt(ref, sr, pulse.minAt) } : null), [rec, pulse, ref, sr])

  const fitPulse = () => {
    if (!rec || !pulse) return
    const a = Math.min(pulse.maxAt, pulse.minAt) / rec.sampleRate
    const b = Math.max(pulse.maxAt, pulse.minAt) / rec.sampleRate
    const pad = Math.max(0.015, (b - a) * 1.5)
    zoomTo({ t0: Math.max(0, a - pad), t1: Math.min(dur, b + pad) })
  }
  // 山がいくつもあるときは、全部が入る範囲を見せる
  const fitAll = () => {
    if (!rec || events.length < 2) return fitPulse()
    const a = Math.min(...events.map((e) => Math.min(e.maxAt, e.minAt))) / sr
    const b = Math.max(...events.map((e) => Math.max(e.maxAt, e.minAt))) / sr
    const pad = Math.max(0.015, (b - a) * 0.15)
    zoomTo({ t0: Math.max(0, a - pad), t1: Math.min(dur, b + pad) })
  }
  // 記録を選び直したら、パルスのまわりを表示する
  useEffect(() => {
    if (!rec) return
    setView({ t0: 0, t1: dur })
    setHist([])
    setCur({ a: null, b: null })
    setActive('a')
    // パルスに合わせるのは次の描画で（pulse が新しい記録のものになってから）
  }, [rec?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  const fitted = useRef<number | null>(null)
  useEffect(() => {
    if (rec && pulse && fitted.current !== rec.id) {
      fitted.current = rec.id
      fitAll()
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
    '+': () => zoomTo(zoomView(view, 0.5, dur)),
    '=': () => zoomTo(zoomView(view, 0.5, dur)),
    '-': () => zoomTo(zoomView(view, 2, dur)),
    '0': () => zoomTo({ t0: 0, t1: dur }),
    Backspace: back,
    i: () => p.onInvert(!p.invert),
  })

  const ms = (i: number) => (rec ? (i / rec.sampleRate) * 1000 : 0)
  const markers: Marker[] = []
  if (rec && show.marks && events.length >= 2) {
    // 山が2つ以上：それぞれの通過時刻（符号が変わる時刻）に番号をつける
    events.forEach((e, k) => markers.push({ t: e.zeroAt / sr, label: String(k + 1), color: '#111827', dashed: true }))
  } else if (rec && pulse && show.marks) {
    markers.push({ t: pulse.maxAt / rec.sampleRate, label: '山', color: '#d55e00' })
    markers.push({ t: pulse.minAt / rec.sampleRate, label: '谷', color: '#0072b2' })
    if (pulse.zeroAt !== null) markers.push({ t: pulse.zeroAt / rec.sampleRate, label: '0', color: '#111827', dashed: true })
  }
  if (rec && rec.triggerAt !== null && show.trigger) markers.push({ t: rec.triggerAt / rec.sampleRate, label: 'トリガー', color: '#b45309', dashed: true })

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
          {rec && <Btn onClick={() => p.onDelete(rec.id)}>このグラフを消す</Btn>}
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
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span>表示</span>
              <Toggle on={show.marks} onClick={() => toggle('marks')}>
                山・通過の印
              </Toggle>
              <Toggle on={show.trigger} onClick={() => toggle('trigger')}>
                トリガー・しきい値
              </Toggle>
              {smooth && (
                <Toggle on={show.raw} onClick={() => toggle('raw')}>
                  平滑化前の波形
                </Toggle>
              )}
              <Toggle on={show.cursors} onClick={() => toggle('cursors')}>
                カーソル
              </Toggle>
              <Toggle on={show.integral} onClick={() => toggle('integral')}>
                ∫V dt のグラフ
              </Toggle>
              <Btn
                onClick={() =>
                  setShow(allOff ? { marks: true, trigger: true, raw: true, cursors: true, integral: true } : { marks: false, trigger: false, raw: false, cursors: false, integral: false })
                }
              >
                {allOff ? 'すべて表示' : '波形だけにする'}
              </Btn>
            </div>
            <div ref={plotsRef} className="flex flex-col gap-1">
              <div className="overflow-hidden rounded-xl border border-slate-200">
                <WaveView
                  data={data}
                  smooth={smooth}
                  sampleRate={rec.sampleRate}
                  view={view}
                  onView={setView}
                  onSelect={zoomTo}
                  dragMode={dragMode}
                  showRaw={show.raw}
                  yMode={yMode}
                  markers={markers}
                  threshold={show.trigger && rec.kind === 'trigger' && !p.hpOn && p.hum === 'off' ? p.threshold : null}
                  height={wide ? 340 : 240}
                  yLabel="V（相対値）"
                  cursors={show.cursors ? cur : undefined}
                  onTap={placeCursor}
                  onCursor={(k, t) => setCur((c) => ({ ...c, [k]: t }))}
                />
              </div>
              {show.integral && (
                <div className="overflow-hidden rounded-xl border border-slate-200">
                  <WaveView
                    data={integF}
                    smooth={null}
                    sampleRate={rec.sampleRate}
                    view={view}
                    onView={setView}
                    onSelect={zoomTo}
                    dragMode={dragMode}
                    yMode="auto"
                    markers={markers.filter((m) => m.label !== 'トリガー')}
                    height={wide ? 200 : 150}
                    color="#7c3aed"
                    yLabel="∫V dt"
                    ariaLabel="起電力の積分"
                    cursors={show.cursors ? cur : undefined}
                    onTap={placeCursor}
                    onCursor={(k, t) => setCur((c) => ({ ...c, [k]: t }))}
                  />
                </div>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Segmented
                label="グラフをドラッグしたとき"
                value={dragMode}
                options={[
                  ['zoom', 'ドラッグで範囲を拡大'],
                  ['pan', 'ドラッグで移動'],
                ]}
                onChange={setDragMode}
              />
              <Btn onClick={back} disabled={!hist.length}>
                ↶ 戻す
              </Btn>
              <Btn onClick={fitAll} disabled={!pulse}>
                山に合わせる
              </Btn>
              <Btn onClick={() => zoomTo(zoomView(view, 0.5, dur))}>拡大 ＋</Btn>
              <Btn onClick={() => zoomTo(zoomView(view, 2, dur))}>縮小 −</Btn>
              <Btn onClick={() => zoomTo({ t0: 0, t1: dur })}>全体</Btn>
            </div>
            <p className="text-xs text-slate-500">
              見たい範囲を横にドラッグすると、そこが拡大されます（「↶
              戻す」で1つ前に）。表示を動かすときは「ドラッグで移動」に切り替えるか、横スクロール。Ctrl（⌘）＋ホイールでも拡大・縮小できます。グラフをタップするとカーソル A・B
              を交互に置き、つかんで動かせます（← → でも動く）。
            </p>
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
            {events.length >= 2 && (
              <div className="flex flex-col gap-2 rounded-xl border border-slate-200 p-3">
                <div className="flex flex-wrap items-center gap-3 text-sm">
                  <b>山ごとの通過時刻（{events.length} 個）</b>
                  <label className="flex items-center gap-2">
                    見つける大きさ
                    <input
                      type="range"
                      min={0.1}
                      max={0.6}
                      step={0.05}
                      value={frac}
                      onChange={(e) => setFrac(Number(e.target.value))}
                      aria-label="山を見つける大きさ（いちばん大きい山に対する割合）"
                      className="h-9 w-28 accent-[#0072b2]"
                    />
                    <span className="tabular-nums">最大の {Math.round(frac * 100)}% 以上</span>
                  </label>
                </div>
                <div className="overflow-x-auto">
                  <table className="text-sm tabular-nums">
                    <thead className="text-left text-xs text-slate-500">
                      <tr>
                        <th className="pr-2 font-normal">使う</th>
                        <th className="pr-4 font-normal">番号</th>
                        <th className="pr-4 font-normal">符号が変わる時刻</th>
                        <th className="pr-4 font-normal">前との差 Δt</th>
                        <th className="pr-4 font-normal">山</th>
                        <th className="pr-4 font-normal">谷</th>
                        <th className="pr-4 font-normal">山と谷の間隔</th>
                        {gfit && <th className="pr-4 font-normal">式とのずれ</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {events.map((e, k) => (
                        <tr
                          key={k}
                          className="cursor-pointer hover:bg-sky-50"
                          onClick={() => zoomTo({ t0: Math.max(0, e.zeroAt / sr - 0.025), t1: Math.min(dur, e.zeroAt / sr + 0.025) })}
                          title="クリックでこの山を拡大"
                        >
                          <td className="pr-2" onClick={(ev) => ev.stopPropagation()}>
                            <input
                              type="checkbox"
                              checked={!skip.has(k)}
                              onChange={() =>
                                setSkip((s0) => {
                                  const s1 = new Set(s0)
                                  if (s1.has(k)) s1.delete(k)
                                  else s1.add(k)
                                  return s1
                                })
                              }
                              aria-label={`山 ${k + 1} を g の計算に使う`}
                              className="h-5 w-5"
                            />
                          </td>
                          <td className="pr-4 font-bold">{k + 1}</td>
                          <td className="pr-4">{fmt((e.zeroAt / sr) * 1000, 2)} ms</td>
                          <td className="pr-4">{k ? <b>{fmt(((e.zeroAt - events[k - 1].zeroAt) / sr) * 1000, 2)} ms</b> : '—'}</td>
                          <td className="pr-4 text-emf">{signed(e.max, 4)}</td>
                          <td className="pr-4 text-pos">{signed(e.min, 4)}</td>
                          <td className="pr-4">{fmt((Math.abs(e.maxAt - e.minAt) / sr) * 1000, 1)} ms</td>
                          {gfit && <td className="pr-4">{used.includes(k) ? `${signed(gfit.residuals[used.indexOf(k)] * 1000, 2)} ms` : '—'}</td>}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="flex flex-wrap items-end gap-3 text-sm">
                  <b className="self-center">g を求める</b>
                  <label className="flex flex-col">
                    <span className="text-xs text-slate-600">コイルの間隔 d（中心どうし）</span>
                    <span className="flex items-center gap-1">
                      <input
                        inputMode="decimal"
                        value={dCm}
                        onChange={(e) => setDCm(e.target.value)}
                        placeholder="例 9.0"
                        className="h-10 w-20 rounded-lg border border-slate-300 px-2"
                        aria-label="コイルの間隔（cm）"
                      />{' '}
                      cm
                    </span>
                  </label>
                  <label className="flex flex-col">
                    <span className="text-xs text-slate-600">放した高さ h（1つ目のコイルの中心から。空欄でもよい）</span>
                    <span className="flex items-center gap-1">
                      <input
                        inputMode="decimal"
                        value={hCm}
                        onChange={(e) => setHCm(e.target.value)}
                        placeholder="例 9.5"
                        className="h-10 w-20 rounded-lg border border-slate-300 px-2"
                        aria-label="放した高さ（cm）"
                      />{' '}
                      cm
                    </span>
                  </label>
                  <div className="self-center">
                    {gfit ? (
                      <span>
                        g = <b className="text-lg">{fmt(gfit.g, 2)}</b> m/s²
                        <span className="ml-2 text-xs text-slate-500">{gfit.method === 'height' ? '（放した高さと通過時刻に自由落下の式を当てはめ）' : '（通過時刻と位置に2次式を当てはめ）'}</span>
                      </span>
                    ) : (
                      <span className="text-xs text-slate-500">{hNum === null && used.length < 3 ? '放した高さがないときは、山が3つ以上いります' : '間隔を入れてください'}</span>
                    )}
                  </div>
                </div>
                <p className="text-xs text-slate-500">
                  「使う」に印をつけた山を、上から等間隔に並んだコイルを順に通ったものとして計算します（底で跳ね返ったときの山などは、印を外します）。「式とのずれ」は、測った時刻 −
                  当てはめた式の時刻。どれかが 1 ms を超えるときは、途中でこすれた・傾いたなど、自由落下でない動きが入っていると考えられます。放した高さを入れると、2次式より少ないずれで g
                  が決まります。
                </p>
              </div>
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
        <RecList recs={p.recs} selected={p.selected} onSelect={p.onSelect} onMemo={p.onMemo} onDelete={p.onDelete} onClearAll={p.onClearAll} />
      </Card>
    </div>
  )
}
