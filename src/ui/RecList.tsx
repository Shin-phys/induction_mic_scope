// 記録の一覧：選ぶ・メモを書く・消す
import { kindLabel, timeLabel, type Rec } from './types'

type Props = {
  recs: Rec[]
  selected: number | null
  onSelect: (id: number) => void
  onMemo: (id: number, memo: string) => void
  onDelete: (id: number) => void
}

export function RecList({ recs, selected, onSelect, onMemo, onDelete }: Props) {
  if (!recs.length) return <p className="text-sm text-slate-500">まだ記録はありません。</p>
  return (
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
  )
}
