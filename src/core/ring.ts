// 直近の標本をためておくリングバッファ。標本の番号は、記録を始めてからの通し番号で扱う
export class Ring {
  readonly buf: Float32Array
  /** これまでに書き込んだ標本の数 */
  total = 0

  constructor(readonly capacity: number) {
    this.buf = new Float32Array(capacity)
  }

  push(chunk: Float32Array) {
    const cap = this.capacity
    let src = chunk
    if (src.length > cap) {
      this.total += src.length - cap
      src = src.subarray(src.length - cap)
    }
    const at = this.total % cap
    const first = Math.min(src.length, cap - at)
    this.buf.set(src.subarray(0, first), at)
    if (first < src.length) this.buf.set(src.subarray(first), 0)
    this.total += src.length
  }

  /** まだ残っているいちばん古い標本の番号 */
  get start() {
    return Math.max(0, this.total - this.capacity)
  }

  /** 通し番号 from 〜 to（to は含まない）の標本。残っていない部分は詰めて返す */
  slice(from: number, to: number): Float32Array {
    const a = Math.max(from, this.start)
    const b = Math.min(to, this.total)
    const out = new Float32Array(Math.max(0, b - a))
    for (let i = a; i < b; i++) out[i - a] = this.buf[i % this.capacity]
    return out
  }

  clear() {
    this.total = 0
    this.buf.fill(0)
  }
}
