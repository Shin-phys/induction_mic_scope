import { useCallback, useEffect, useRef, useState } from 'react'
import { listInputs, micSupported, openInput, type InputHandle } from '../audio/capture'
import { Engine, type Recorded } from '../audio/engine'
import { parseWaveCsv } from '../core/csv'
import { noiseLevel } from '../core/filters'
import { parseWav } from '../core/wav'
import { AnalyzeTab, type Hum } from './AnalyzeTab'
import { RecordTab } from './RecordTab'
import { SetupTab } from './SetupTab'
import { useKeys } from './hooks'
import type { Rec, Tab } from './types'

const TABS: [Tab, string][] = [
  ['setup', '1 準備'],
  ['record', '2 記録'],
  ['analyze', '3 解析'],
]

export default function App() {
  const [tab, setTab] = useState<Tab>('setup')
  const [input, setInput] = useState<InputHandle | null>(null)
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([])
  const [deviceId, setDeviceId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const engine = useRef<Engine | null>(null)
  const [range, setRange] = useState(0.2)
  const [threshold, setThreshold] = useState(0.01)
  const [pre, setPre] = useState(0.2)
  const [post, setPost] = useState(0.8)
  const [smoothMs, setSmoothMs] = useState(1)
  const [armed, setArmed] = useState(false)
  const [manual, setManual] = useState(false)
  const [manualSec, setManualSec] = useState(0)
  const [autoJump, setAutoJump] = useState(true)
  const [keepWaiting, setKeepWaiting] = useState(false)
  const [recs, setRecs] = useState<Rec[]>([])
  const [selected, setSelected] = useState<number | null>(null)
  // 記録を消す。選んでいた記録なら、残りのうち最新のものを選び直す
  const deleteRec = (id: number) => {
    const rest = recs.filter((r) => r.id !== id)
    setRecs(rest)
    if (selected === id) setSelected(rest.length ? rest[rest.length - 1].id : null)
  }
  const clearAll = () => {
    setRecs([])
    setSelected(null)
  }
  const [invert, setInvert] = useState(false)
  const [hum, setHum] = useState<Hum>('off')
  const [hpOn, setHpOn] = useState(false)
  const [tauMs, setTauMs] = useState(20)
  const [noise, setNoise] = useState<{ sd: number; threshold: number } | null>(null)
  const [measuring, setMeasuring] = useState(false)
  const [clipped, setClipped] = useState(false)
  const [importError, setImportError] = useState<string | null>(null)
  const nextId = useRef(1)
  const opts = useRef({ autoJump, keepWaiting })
  opts.current = { autoJump, keepWaiting }

  const sr = input?.sampleRate ?? 48000
  const smoothN = Math.max(1, Math.round((Math.max(smoothMs, 0.5) / 1000) * sr))

  const addRec = useCallback((r: Omit<Rec, 'id' | 'name' | 'memo' | 'at'> & { name?: string }) => {
    const id = nextId.current++
    const rec: Rec = { ...r, id, name: r.name ?? `記録${id}`, memo: '', at: new Date() }
    setRecs((rs) => [...rs.slice(-19), rec])
    setSelected(id)
    return rec
  }, [])

  // 入力を開く・閉じる
  const stopInput = useCallback(() => {
    engine.current?.trigger.disarm()
    engine.current?.stopManual()
    engine.current = null
    setInput((h) => {
      h?.stop()
      return null
    })
    setArmed(false)
    setManual(false)
  }, [])

  const startInput = useCallback(
    async (id: string | null) => {
      setError(null)
      setBusy(true)
      engine.current = null
      setInput((h) => {
        h?.stop()
        return null
      })
      try {
        const eng: { current: Engine | null } = { current: null }
        const h = await openInput(id, (c) => eng.current?.push(c))
        const e = new Engine(h.sampleRate, { threshold, pre: Math.round(pre * h.sampleRate), post: Math.round(post * h.sampleRate), smooth: Math.round(h.sampleRate / 1000) })
        e.onRecorded = (r: Recorded) => {
          addRec({ data: r.data, sampleRate: r.sampleRate, triggerAt: r.triggerAt, kind: r.kind })
          if (r.kind === 'trigger') {
            if (opts.current.keepWaiting) e.trigger.arm()
            else setArmed(false)
          } else setManual(false)
          if (opts.current.autoJump && !(r.kind === 'trigger' && opts.current.keepWaiting)) setTab('analyze')
        }
        eng.current = e
        engine.current = e
        setInput(h)
        setClipped(false)
        const list = await listInputs()
        setDevices(list)
        const used = (h.settings.deviceId as string | undefined) ?? id
        setDeviceId(used ?? list[0]?.deviceId ?? null)
      } catch (err) {
        const name = (err as DOMException)?.name
        setError(
          name === 'NotAllowedError'
            ? 'マイクの使用が許可されませんでした。アドレスバーの左のアイコンから、このページのマイクを「許可」にしてください。'
            : name === 'NotFoundError'
              ? 'マイク（入力機器）が見つかりません。プラグがしっかり挿さっているか確かめてください。'
              : `マイクを開けませんでした（${name ?? String(err)}）。`,
        )
      } finally {
        setBusy(false)
      }
    },
    [addRec, threshold, pre, post],
  )

  useEffect(
    () => () => {
      if (engine.current) stopInput()
    },
    [stopInput],
  )

  // 設定をエンジンに伝える
  useEffect(() => {
    const e = engine.current
    if (!e) return
    e.trigger.opts.threshold = threshold
    e.trigger.opts.pre = Math.round(pre * e.sampleRate)
    e.trigger.opts.post = Math.round(post * e.sampleRate)
  }, [threshold, pre, post, input])

  // 手動記録の秒数・頭打ちの表示
  useEffect(() => {
    if (!input) return
    const id = setInterval(() => {
      const e = engine.current
      if (!e) return
      setManualSec(e.manualSec)
      if (e.maxSeen > 0.98) setClipped(true)
    }, 200)
    return () => clearInterval(id)
  }, [input])

  const measure = () => {
    const e = engine.current
    if (!e) return
    setMeasuring(true)
    setTimeout(() => {
      const n = noiseLevel(e.recent(2), Math.round(e.sampleRate / 1000))
      setNoise(n)
      setThreshold(n.threshold)
      setMeasuring(false)
    }, 2100)
  }

  const arm = () => {
    const e = engine.current
    if (!e || e.recordingManual) return
    e.trigger.arm()
    setArmed(true)
  }
  const disarm = () => {
    engine.current?.trigger.disarm()
    setArmed(false)
  }
  const toggleManual = () => {
    const e = engine.current
    if (!e) return
    if (e.recordingManual) e.stopManual()
    else {
      e.startManual()
      setManual(true)
    }
  }

  const importFile = async (f: File) => {
    setImportError(null)
    try {
      const isWav = /\.wav$/i.test(f.name) || f.type.includes('wav')
      const s = isWav ? parseWav(await f.arrayBuffer()) : parseWaveCsv(await f.text())
      if (s.data.length < 10) throw new Error('データが短すぎます')
      addRec({ data: s.data, sampleRate: s.sampleRate, triggerAt: null, kind: 'file', name: f.name.replace(/\.[^.]+$/, '') })
    } catch (err) {
      setImportError(`読み込めませんでした：${(err as Error).message}`)
    }
  }

  useKeys({
    Space: () => {
      if (!engine.current) return
      if (armed) disarm()
      else arm()
    },
  })

  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-10 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2">
          <h1 className="text-lg font-bold text-slate-900">コイルで見る電磁誘導</h1>
          <nav className="flex gap-1" aria-label="画面の切り替え">
            {TABS.map(([k, label]) => (
              <button
                key={k}
                onClick={() => setTab(k)}
                aria-current={tab === k}
                className={`min-h-11 rounded-lg px-4 text-sm font-bold ${tab === k ? 'bg-pos text-white' : 'text-slate-700 hover:bg-slate-100'}`}
              >
                {label}
              </button>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-2">
            {input && (
              <button
                onClick={() => (armed ? disarm() : arm())}
                disabled={manual}
                aria-pressed={armed}
                title="Space キー（どの画面でも）"
                className={`min-h-11 rounded-lg px-4 text-sm font-bold disabled:opacity-40 ${armed ? 'animate-pulse bg-amber-300 text-amber-950' : 'bg-emf text-white'}`}
              >
                {armed ? '待っています…（やめる）' : '● 記録を待つ'}
              </button>
            )}
            <span className={`text-xs ${input ? 'text-ok' : 'text-slate-500'}`}>{input ? `入力中：${input.label}` : '入力なし'}</span>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-5xl p-3">
        {!micSupported() && tab !== 'analyze' && (
          <p className="mb-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
            このブラウザではマイクが使えません（HTTPS のページで、Chrome か Edge を使ってください）。記録したファイルの解析はできます。
          </p>
        )}
        {tab === 'setup' && (
          <SetupTab
            input={input}
            devices={devices}
            deviceId={deviceId}
            error={error}
            busy={busy}
            engine={engine}
            smoothN={smoothN}
            range={range}
            onRange={setRange}
            onStart={() => void startInput(null)}
            onStop={stopInput}
            onDevice={(id) => void startInput(id)}
            noise={noise}
            measuring={measuring}
            onMeasure={measure}
            clipped={clipped}
          />
        )}
        {tab === 'record' && (
          <RecordTab
            hasInput={!!input}
            engine={engine}
            smoothN={smoothN}
            range={range}
            onRange={setRange}
            threshold={threshold}
            onThreshold={setThreshold}
            pre={pre}
            post={post}
            onPre={setPre}
            onPost={setPost}
            armed={armed}
            onArm={arm}
            onDisarm={disarm}
            manual={manual}
            manualSec={manualSec}
            onManual={toggleManual}
            autoJump={autoJump}
            onAutoJump={setAutoJump}
            keepWaiting={keepWaiting}
            onKeepWaiting={setKeepWaiting}
            recs={recs}
            selected={selected}
            onSelect={(id) => {
              setSelected(id)
              setTab('analyze')
            }}
            onMemo={(id, memo) => setRecs((rs) => rs.map((r) => (r.id === id ? { ...r, memo } : r)))}
            onDelete={deleteRec}
            onClearAll={clearAll}
            onGoSetup={() => setTab('setup')}
          />
        )}
        {tab === 'analyze' && (
          <AnalyzeTab
            recs={recs}
            selected={selected}
            onSelect={setSelected}
            onMemo={(id, memo) => setRecs((rs) => rs.map((r) => (r.id === id ? { ...r, memo } : r)))}
            onDelete={deleteRec}
            onClearAll={clearAll}
            smoothMs={smoothMs}
            onSmoothMs={setSmoothMs}
            invert={invert}
            onInvert={setInvert}
            onImport={(f) => void importFile(f)}
            importError={importError}
            threshold={threshold}
            hum={hum}
            onHum={setHum}
            hpOn={hpOn}
            onHpOn={setHpOn}
            tauMs={tauMs}
            onTauMs={setTauMs}
          />
        )}
        <footer className="mt-6 text-center text-xs leading-relaxed text-slate-500">
          <p>音は端末の中だけで処理し、外部には送りません。記録はページを閉じると消えるので、必要なものは CSV か WAV で保存してください。</p>
        </footer>
      </main>
    </div>
  )
}
