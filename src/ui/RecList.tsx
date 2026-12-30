// 記録の一覧：選ぶ・メモを書く・消す（1件ずつ、またはすべて）
import { useEffect, useState } from 'react'
import { kindLabel, timeLabel, type Rec } from './types'

type Props = {
  recs: Rec[]
  selected: number | null
  onSelect: (id: number) => void
  onMemo: (id: number, memo: string) => void
  onDelete: (id: number) => void
  onClearAll?: () => void
}

/** 「すべて消す」：押すと確かめるボタンに変わり、もう一度押すと消す（3秒で元に戻る） */
export function ClearAllButton({ count, onClear }: { count: number; onClear: () => void }) {
  const [ask, setAsk] = useState(false)
  useEffect(() => {
    if (!ask) return
    const id = setTimeout(() => setAsk(false), 3000)
    return () => clearTimeout(id)
  }, [ask])
  if (!count) return null
  return (
    <button
      onClick={() => {
        if (ask) {
          setAsk(false)
          onClear()
        } else setAsk(true)
      }}
      className={`min-h-10 rounded-md border px-3 text-sm font-bold ${ask ? 'border-red-600 bg-red-600 text-white' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'}`}
    >
      {ask ? `本当に ${count} 件とも消す` : 'すべて消す'}
    </button>
  )
}

export function RecList({ recs, selected, onSelect, onMemo, onDelete, onClearAll }: Props) {
  if (!recs.length) return <p className="text-sm text-slate-500">まだ記録はありません。</p>
  return (
    <div className="flex flex-col gap-2">
      {onClearAll && (
        <div className="flex justify-end">
          <ClearAllButton count={recs.length} onClear={onClearAll} />
        </div>
      )}
      <ul className="flex flex-col gap-1.5">
        {[...recs].reverse().map((r) => (
          <li key={r.id} className={`flex flex-wrap items-center gap-2 rounded-lg border px-2 py-1.5 ${r.id === selected ? 'border-pos bg-sky-50' : 'border-slate-200 bg-white'}`}>
            <button onClick={() => onSelect(r.id)} className="min-h-10 min-w-0 flex-1 basis-40 text-left text-sm">
              <b>{r.name}</b>
              <span className="ml-2 text-xs text-slate-500">
                {kindLabel[r.kind]}・{timeLabel(r.at)}・{((r.data.length / r.sampleRate) * 1000).toFixed(0)} ms
              </span>
            </button>
            <input
              value={r.memo}
              onChange={(e) => onMemo(r.id, e.target.value)}
              placeholder="メモ（高さ・極の向きなど）"
              aria-label={`${r.name}のメモ`}
              className="min-h-10 min-w-0 flex-1 basis-48 rounded-md border border-slate-300 px-2 text-sm"
            />
            <button onClick={() => onDelete(r.id)} className="min-h-10 rounded-md px-2 text-sm text-slate-500 hover:bg-slate-100" aria-label={`${r.name}を消す`}>
              消す
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
