// 入力の標本を受け取り、直近 3 秒をため、トリガー記録・手動記録・レベル表示に回す
import { Ring } from '../core/ring'
import { TriggerRecorder, type TriggerOptions } from '../core/trigger'

export const RING_SEC = 3
export const MANUAL_MAX_SEC = 10

export type Recorded = { data: Float32Array; sampleRate: number; triggerAt: number | null; kind: 'trigger' | 'manual' }

export class Engine {
  readonly ring: Ring
  readonly trigger: TriggerRecorder
  /** 直近の塊の最大の絶対値（表示用、ゆっくり下がる） */
  peak = 0
  /** これまでの最大の絶対値（頭打ちの確認用） */
  maxSeen = 0
  private manual: Float32Array[] | null = null
  private manualLen = 0
  onRecorded: (r: Recorded) => void = () => {}

  constructor(
    readonly sampleRate: number,
    opts: TriggerOptions,
  ) {
    this.ring = new Ring(Math.round(sampleRate * RING_SEC))
    this.trigger = new TriggerRecorder(this.ring, opts)
  }

  push(chunk: Float32Array) {
    this.ring.push(chunk)
    let m = 0
    for (let i = 0; i < chunk.length; i++) m = Math.max(m, Math.abs(chunk[i]))
    this.peak = Math.max(m, this.peak * 0.9)
    this.maxSeen = Math.max(this.maxSeen, m)
    const cap = this.trigger.feed(chunk)
    if (cap) this.onRecorded({ data: cap.data, sampleRate: this.sampleRate, triggerAt: cap.triggerAt, kind: 'trigger' })
    if (this.manual) {
      this.manual.push(chunk.slice())
      this.manualLen += chunk.length
      if (this.manualLen >= MANUAL_MAX_SEC * this.sampleRate) this.stopManual()
    }
  }

  get manualSec() {
    return this.manual ? this.manualLen / this.sampleRate : 0
  }
  get recordingManual() {
    return this.manual !== null
  }

  startManual() {
    this.manual = []
    this.manualLen = 0
  }

  stopManual() {
    if (!this.manual) return
    const data = new Float32Array(this.manualLen)
    let o = 0
    for (const c of this.manual) {
      data.set(c, o)
      o += c.length
    }
    this.manual = null
    this.manualLen = 0
    if (data.length) this.onRecorded({ data, sampleRate: this.sampleRate, triggerAt: null, kind: 'manual' })
  }

  /** 直近 sec 秒の標本 */
  recent(sec: number): Float32Array {
    const n = Math.round(sec * this.sampleRate)
    return this.ring.slice(this.ring.total - n, this.ring.total)
  }
}
