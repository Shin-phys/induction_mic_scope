// 記録：しきい値を超えたら自動で切り出す（トリガー）／ボタンで始めて止める（手動）
import type { RefObject } from 'react'
import type { Engine } from '../audio/engine'
import { MANUAL_MAX_SEC } from '../audio/engine'
import { LiveScope } from './LiveScope'
import { RecList } from './RecList'
import { Btn, Card, Segmented, Toggle, fmt } from './common'
import type { Rec } from './types'

type Props = {
  hasInput: boolean
  engine: RefObject<Engine | null>
  smoothN: number
  range: number
  onRange: (r: number) => void
  threshold: number
  onThreshold: (v: number) => void
  pre: number
  post: number
  onPre: (v: number) => void
  onPost: (v: number) => void
  armed: boolean
  onArm: () => void
  onDisarm: () => void
  manual: boolean
  manualSec: number
  onManual: () => void
  autoJump: boolean
  onAutoJump: (v: boolean) => void
  keepWaiting: boolean
  onKeepWaiting: (v: boolean) => void
  recs: Rec[]
  selected: number | null
  onSelect: (id: number) => void
  onMemo: (id: number, memo: string) => void
  onDelete: (id: number) => void
  onClearAll: () => void
  onGoSetup: () => void
}

export function RecordTab(p: Props) {
  if (!p.hasInput)
    return (
      <Card>
        <p className="text-sm">
          先に「準備」タブでマイクを使えるようにしてください。
          <button onClick={p.onGoSetup} className="ml-2 font-bold text-pos underline">
            準備へ
          </button>
        </p>
      </Card>
    )
  const lg = Math.log10(p.threshold)
  return (
    <div className="flex flex-col gap-3">
      {p.armed && (
        <div className="rounded-2xl bg-amber-300 px-4 py-3 text-center text-lg font-bold text-amber-950" role="status">
          記録を待っています。磁石を落としてください
        </div>
      )}
      {p.manual && (
        <div className="rounded-2xl bg-red-200 px-4 py-3 text-center text-lg font-bold text-red-900" role="status">
          手動で記録中　{fmt(p.manualSec, 1)} 秒（最長 {MANUAL_MAX_SEC} 秒）
        </div>
      )}
      <Card className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="flex-1 font-bold">いまの入力</h2>
          <Segmented
            label="縦の範囲"
            value={String(p.range)}
            options={[
              ['0.05', '±0.05'],
              ['0.2', '±0.2'],
              ['1', '±1'],
            ]}
            onChange={(v) => p.onRange(Number(v))}
          />
        </div>
        <LiveScope engine={p.engine} threshold={p.threshold} smooth={p.smoothN} height={180} range={p.range} />
        <label className="flex flex-wrap items-center gap-2 text-sm">
          <span className="w-24 shrink-0">しきい値</span>
          <input
            type="range"
            min={-3}
            max={-0.3}
            step={0.01}
            value={lg}
            onChange={(e) => p.onThreshold(10 ** Number(e.target.value))}
            className="h-9 min-w-40 flex-1 accent-[#e69f00]"
            aria-label="しきい値"
          />
          <b className="w-20 text-right tabular-nums">{fmt(p.threshold, 4)}</b>
        </label>
        <p className="text-xs text-slate-500">黄色の点線がしきい値です。1 ms ごとに平均した入力が、この線を超えたら記録します。雑音で反応するときは上げます。</p>
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <span>超える前</span>
          <Segmented
            label="超える前に残す時間"
            value={String(p.pre)}
            options={[
              ['0.1', '0.1 秒'],
              ['0.2', '0.2 秒'],
              ['0.5', '0.5 秒'],
            ]}
            onChange={(v) => p.onPre(Number(v))}
            disabled={p.armed}
          />
          <span>超えた後</span>
          <Segmented
            label="超えた後に残す時間"
            value={String(p.post)}
            options={[
              ['0.3', '0.3 秒'],
              ['0.8', '0.8 秒'],
              ['2', '2 秒'],
            ]}
            onChange={(v) => p.onPost(Number(v))}
            disabled={p.armed}
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {p.armed ? (
            <Btn kind="rec" onClick={p.onDisarm}>
              ■ 待つのをやめる
            </Btn>
          ) : (
            <Btn kind="rec" onClick={p.onArm} disabled={p.manual}>
              ● 記録を待つ
            </Btn>
          )}
          <Btn onClick={p.onManual} disabled={p.armed}>
            {p.manual ? '■ 手動記録を止める' : '手動で記録する'}
          </Btn>
          <Toggle on={p.autoJump} onClick={() => p.onAutoJump(!p.autoJump)}>
            記録したら解析へ
          </Toggle>
          <Toggle on={p.keepWaiting} onClick={() => p.onKeepWaiting(!p.keepWaiting)}>
            続けて待つ
          </Toggle>
        </div>
        <p className="text-xs text-slate-500">手動記録は、磁石をゆっくり出し入れする実験用です。「続けて待つ」をオンにすると、1回記録したあともすぐ次を待ちます。</p>
      </Card>
      <Card>
        <h2 className="mb-2 font-bold">記録の一覧</h2>
        <RecList recs={p.recs} selected={p.selected} onSelect={p.onSelect} onMemo={p.onMemo} onDelete={p.onDelete} onClearAll={p.onClearAll} />
      </Card>
    </div>
  )
}
