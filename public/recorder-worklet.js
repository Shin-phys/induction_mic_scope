// マイク入力の標本を、そのまま（加工せずに）メインスレッドへ送る。
// 128 標本ずつ届くので、BATCH 標本ためてから送る。
const BATCH = 1024

class RecorderProcessor extends AudioWorkletProcessor {
  constructor() {
    super()
    this.buf = new Float32Array(BATCH)
    this.n = 0
  }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0]
    if (ch) {
      let i = 0
      while (i < ch.length) {
        const k = Math.min(ch.length - i, BATCH - this.n)
        this.buf.set(ch.subarray(i, i + k), this.n)
        this.n += k
        i += k
        if (this.n === BATCH) {
          this.port.postMessage(this.buf, [this.buf.buffer])
          this.buf = new Float32Array(BATCH)
          this.n = 0
        }
      }
    }
    return true
  }
}

registerProcessor('recorder-processor', RecorderProcessor)
