import type { ReactNode } from 'react'

export function Header({ title, onHome, right }: { title: string; onHome: () => void; right?: ReactNode }) {
  return (
    <header className="z-10 flex items-center gap-2 border-b border-slate-200 bg-white px-2 py-1 lg:sticky lg:top-0">
      <button onClick={onHome} className="min-h-11 rounded-lg px-2 text-sm text-slate-600 hover:bg-slate-100">
        ← もどる
      </button>
      <h1 className="flex-1 text-center text-base font-bold text-slate-800">{title}</h1>
      <div className="min-w-16 text-right">{right}</div>
    </header>
  )
}

export function Btn({ onClick, children, kind = 'ghost', disabled, label }: { onClick: () => void; children: ReactNode; kind?: 'primary' | 'ghost' | 'rec'; disabled?: boolean; label?: string }) {
  const cls = kind === 'primary' ? 'bg-pos text-white border-pos' : kind === 'rec' ? 'bg-emf text-white border-emf' : 'bg-white text-slate-700 border-slate-300'
  return (
    <button onClick={onClick} disabled={disabled} aria-label={label} className={`min-h-11 rounded-lg border px-3 text-sm font-bold active:translate-y-px disabled:opacity-40 ${cls}`}>
      {children}
    </button>
  )
}

/** 押すたびに切り替わるボタン */
export function Toggle({ on, onClick, children, disabled, title }: { on: boolean; onClick: () => void; children: ReactNode; disabled?: boolean; title?: string }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      aria-pressed={on}
      title={title}
      className={`min-h-11 rounded-lg border px-3 text-sm font-bold disabled:opacity-40 ${on ? 'border-pos bg-pos text-white' : 'border-slate-300 bg-white text-slate-700'}`}
    >
      {children}
    </button>
  )
}

/** いくつかの中から1つをえらぶボタンの並び */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
  disabled,
}: {
  value: T
  options: [T, string, boolean?][]
  onChange: (v: T) => void
  label: string
  disabled?: boolean
}) {
  return (
    <div className="inline-flex max-w-full flex-wrap overflow-hidden rounded-lg border border-slate-300" role="group" aria-label={label}>
      {options.map(([v, text, off]) => (
        <button
          key={v}
          onClick={() => onChange(v)}
          disabled={disabled || off}
          aria-pressed={value === v}
          className={`min-h-11 px-3 text-sm font-bold disabled:opacity-40 ${value === v ? 'bg-pos text-white' : 'bg-white text-slate-700'}`}
        >
          {text}
        </button>
      ))}
    </div>
  )
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <section className={`rounded-2xl border border-slate-200 bg-white p-3 shadow-sm ${className}`}>{children}</section>
}

/** つまみで値を変える。表示用の値（単位つき）で受け渡す */
export function Slider({
  label,
  value,
  min,
  max,
  step,
  unit,
  digits = 0,
  onChange,
  disabled,
}: {
  label: string
  value: number
  min: number
  max: number
  step: number
  unit: string
  digits?: number
  onChange: (v: number) => void
  disabled?: boolean
}) {
  return (
    <label className={`flex min-w-0 flex-1 basis-40 flex-col text-sm ${disabled ? 'opacity-40' : ''}`}>
      <span className="flex justify-between gap-2 text-slate-700">
        <span>{label}</span>
        <b className="tabular-nums text-slate-900">
          {fmt(value, digits)} {unit}
        </b>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value))}
        aria-label={label}
        className="h-9 min-w-0 accent-[#0072b2]"
      />
    </label>
  )
}

export const fmt = (v: number, digits = 1) => {
  const s = v.toFixed(Math.max(0, digits))
  return (Number(s) === 0 ? (0).toFixed(Math.max(0, digits)) : s).replace('-', '−')
}
export const signed = (v: number, digits = 1) => (Number(v.toFixed(Math.max(0, digits))) > 0 ? `+${fmt(v, digits)}` : fmt(v, digits))
/** 範囲 lim の値を読むときの小数の桁数（有効数字おおよそ3桁） */
export const digitsFor = (lim: number) => Math.max(0, 2 - Math.floor(Math.log10(Math.max(lim, 1e-12)) + 1e-9))
