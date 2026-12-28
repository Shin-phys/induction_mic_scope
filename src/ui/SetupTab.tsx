// 準備：安全の注意、配線、入力機器の選択と設定の確認、いまの入力、雑音の測定
import type { RefObject } from 'react'
import type { Engine } from '../audio/engine'
import type { InputHandle } from '../audio/capture'
import { LiveScope } from './LiveScope'
import { Btn, Card, Segmented, fmt } from './common'

type Props = {
  input: InputHandle | null
  devices: MediaDeviceInfo[]
  deviceId: string | null
  error: string | null
  busy: boolean
  engine: RefObject<Engine | null>
  smoothN: number
  range: number
  onRange: (r: number) => void
  onStart: () => void
  onStop: () => void
  onDevice: (id: string) => void
  noise: { sd: number; threshold: number } | null
  measuring: boolean
  onMeasure: () => void
  clipped: boolean
}

function check(v: boolean | undefined) {
  if (v === undefined) return <span className="text-slate-500">不明</span>
  return v ? <b className="text-emf">オン（波形が加工されるおそれ）</b> : <b className="text-ok">オフ</b>
}

export function SetupTab(p: Props) {
  const s = p.input?.settings
  return (
    <div className="flex flex-col gap-3">
      <Card className="border-2 border-red-300 bg-red-50">
        <h2 className="font-bold text-red-800">安全のために</h2>
        <ul className="mt-1 list-disc pl-5 text-sm leading-relaxed text-red-900">
          <li>
            マイク端子につなぐのは<b>コイルだけ</b>です。電源装置・電池・コンセントにつながった回路には、絶対につながないでください。
          </li>
          <li>強い磁石（ネオジム磁石）を、PC・スマホ・カードに近づけないでください。落とす実験は、端末から離れたところで行います。</li>
          <li>落ちた磁石は割れやすいので、下にクッションを置きます。</li>
        </ul>
      </Card>

      <Card>
        <h2 className="font-bold">つなぎ方</h2>
        <svg viewBox="0 0 640 134" className="mt-2 w-full max-w-2xl" role="img" aria-label="配線図：マイク端子の MIC から 2.2 キロオームの抵抗、コイル、GND の順につなぐ">
          <g fontSize="14" fill="#1f2933">
            <rect x="10" y="30" width="120" height="56" rx="8" fill="#f1f5f9" stroke="#64748b" />
            <text x="70" y="54" textAnchor="middle" fontWeight="700">
              4極プラグ
            </text>
            <text x="70" y="74" textAnchor="middle" fontSize="12">
              MIC（根元）・GND
            </text>
            <path d="M130 44H200" stroke="#1f2933" strokeWidth="2" />
            <text x="165" y="36" textAnchor="middle" fontSize="12">
              MIC
            </text>
            <path d="M200 44l8-10 10 20 10-20 10 20 10-20 10 20 8-10" fill="none" stroke="#1f2933" strokeWidth="2" />
            <text x="236" y="76" textAnchor="middle" fontSize="12">
              抵抗 約 2.2 kΩ
            </text>
            <path d="M266 44H360" stroke="#1f2933" strokeWidth="2" />
            {[0, 1, 2, 3, 4].map((k) => (
              <ellipse key={k} cx={380 + k * 16} cy="58" rx="9" ry="22" fill="none" stroke="#b45309" strokeWidth="2.5" />
            ))}
            <path d="M360 44H371M453 58H470V100H70V86" fill="none" stroke="#1f2933" strokeWidth="2" />
            <text x="412" y="124" textAnchor="middle" fontSize="12">
              コイル（銅線 15〜20 回巻き）
            </text>
            <text x="165" y="94" textAnchor="middle" fontSize="12">
              GND
            </text>
            <text x="500" y="40" fontSize="12" fill="#475569">
              磁石をコイルの中に
            </text>
            <text x="500" y="58" fontSize="12" fill="#475569">
              落とす・出し入れする
            </text>
          </g>
        </svg>
        <ul className="mt-2 list-disc pl-5 text-sm leading-relaxed text-slate-700">
          <li>マイク付きイヤホン（4極）のケーブルを使います。L・R の線はつながずにテープで巻いておきます。</li>
          <li>
            Windows では「設定 → サウンド → 入力」に <b>Headset Microphone</b> などの外部マイクが出ていることを確かめ、そのプロパティで「音声の強化」をオフにします。
          </li>
          <li>マイクとして認識されないときは、抵抗の値を 1〜4.7 kΩ の間で変えてみます。</li>
        </ul>
      </Card>

      <Card className="flex flex-col gap-2">
        <h2 className="font-bold">入力（マイク）</h2>
        {!p.input ? (
          <div className="flex flex-wrap items-center gap-2">
            <Btn kind="primary" onClick={p.onStart} disabled={p.busy}>
              マイクを使う
            </Btn>
            <span className="text-sm text-slate-600">ブラウザがマイクの許可を求めます。音は端末の中だけで処理し、外部には送りません。</span>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <label className="flex min-w-0 flex-1 items-center gap-2 text-sm">
                <span className="shrink-0">入力機器</span>
                <select
                  value={p.deviceId ?? ''}
                  onChange={(e) => p.onDevice(e.target.value)}
                  disabled={p.busy}
                  className="min-h-11 min-w-0 flex-1 rounded-lg border border-slate-300 px-2"
                  aria-label="入力機器"
                >
                  {p.devices.map((d) => (
                    <option key={d.deviceId} value={d.deviceId}>
                      {d.label || '（名前なし）'}
                    </option>
                  ))}
                </select>
              </label>
              <Btn onClick={p.onStop}>止める</Btn>
            </div>
            <table className="self-start text-sm">
              <tbody>
                <tr>
                  <td className="pr-3 text-slate-600">使用中</td>
                  <td>
                    <b>{p.input.label}</b>（{p.input.sampleRate.toLocaleString()} Hz）
                  </td>
                </tr>
                <tr>
                  <td className="pr-3 text-slate-600">エコー除去</td>
                  <td>{check(s?.echoCancellation as boolean | undefined)}</td>
                </tr>
                <tr>
                  <td className="pr-3 text-slate-600">ノイズ抑制</td>
                  <td>{check(s?.noiseSuppression as boolean | undefined)}</td>
                </tr>
                <tr>
                  <td className="pr-3 text-slate-600">自動音量調整</td>
                  <td>{check(s?.autoGainControl as boolean | undefined)}</td>
                </tr>
              </tbody>
            </table>
            <p className="text-xs text-slate-500">内蔵マイク（「マイク配列」など）になっていたら、上で外部マイクを選び直します。PC を指で軽く叩いて波形が大きく動くなら、内蔵マイクを使っています。</p>
          </>
        )}
        {p.error && <p className="rounded-lg bg-red-50 p-2 text-sm text-red-800">{p.error}</p>}
      </Card>

      {p.input && (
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
          <LiveScope engine={p.engine} threshold={null} smooth={p.smoothN} height={180} range={p.range} />
          {p.clipped && <p className="rounded-lg bg-amber-50 p-2 text-sm text-amber-900">入力が頭打ち（±1）になりました。巻数を減らすか、入力の音量（マイク ブースト）を下げてください。</p>}
          <div className="flex flex-wrap items-center gap-2">
            <Btn onClick={p.onMeasure} disabled={p.measuring}>
              {p.measuring ? '測定中…（静かに）' : '雑音を測る（2 秒）'}
            </Btn>
            {p.noise && (
              <span className="text-sm">
                雑音の幅 {fmt(p.noise.sd, 4)} → しきい値を <b>{fmt(p.noise.threshold, 4)}</b> にしました
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500">磁石をコイルに通して、橙の線が雑音よりはっきり振れれば準備完了です。「記録」タブへ進みます。</p>
        </Card>
      )}
    </div>
  )
}
