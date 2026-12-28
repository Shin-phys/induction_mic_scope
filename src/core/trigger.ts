// しきい値を超えたら、その前後を切り出すトリガー記録
import { Ring } from './ring'

export type TriggerOptions = {
  /** しきい値（入力いっぱいを 1 とした相対値）。平滑化した信号の絶対値と比べる */
  threshold: number
  /** 超えた点より前・後に残す標本の数 */
  pre: number
  post: number
  /** トリガーの判定に使う移動平均の幅（標本の数） */
  smooth: number
}

export type Capture = {
  data: Float32Array
  /** data の中で、しきい値を超えた標本の位置 */
  triggerAt: number
}

export class TriggerRecorder {
  armed = false
  private hist: Float32Array
  private hi = 0
  private sum = 0
  private filled = 0
  private hitAt: number | null = null

  constructor(
    private ring: Ring,
    public opts: TriggerOptions,
  ) {
    this.hist = new Float32Array(Math.max(1, opts.smooth))
  }

  arm() {
    this.armed = true
    this.hitAt = null
  }

  disarm() {
    this.armed = false
    this.hitAt = null
  }

  get waiting() {
    return this.armed && this.hitAt === null
  }

  /** ring.push(chunk) のあとに呼ぶ。切り出しが終わったらその結果を返し、待ち受けを止める */
  feed(chunk: Float32Array): Capture | null {
    const w = this.hist.length
    const base = this.ring.total - chunk.length
    for (let k = 0; k < chunk.length; k++) {
      // 移動平均を1標本ずつ更新する
      this.sum += chunk[k] - this.hist[this.hi]
      this.hist[this.hi] = chunk[k]
      this.hi = (this.hi + 1) % w
      if (this.filled < w) this.filled++
      if (this.armed && this.hitAt === null && this.filled === w && Math.abs(this.sum / w) > this.opts.threshold) {
        // 移動平均の中心の位置を、超えた点とする
        this.hitAt = base + k - Math.floor(w / 2)
      }
    }
    if (this.hitAt !== null && this.ring.total >= this.hitAt + this.opts.post) {
      const from = Math.max(this.hitAt - this.opts.pre, this.ring.start)
      const data = this.ring.slice(from, this.hitAt + this.opts.post)
      const cap = { data, triggerAt: this.hitAt - from }
      this.disarm()
      return cap
    }
    return null
  }
}
