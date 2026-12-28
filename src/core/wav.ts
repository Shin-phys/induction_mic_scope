// WAV の読み込み（PCM 8/16/24/32 ビット整数、32/64 ビット浮動小数）と書き出し（16 ビット PCM、モノラル）
export type Sound = { sampleRate: number; data: Float32Array }

export function parseWav(buf: ArrayBuffer): Sound {
  const v = new DataView(buf)
  const tag = (o: number) => String.fromCharCode(v.getUint8(o), v.getUint8(o + 1), v.getUint8(o + 2), v.getUint8(o + 3))
  if (buf.byteLength < 12 || tag(0) !== 'RIFF' || tag(8) !== 'WAVE') throw new Error('WAV ファイルではありません')
  let off = 12
  let fmt: { format: number; channels: number; rate: number; bits: number } | null = null
  while (off + 8 <= buf.byteLength) {
    const id = tag(off)
    const size = v.getUint32(off + 4, true)
    const body = off + 8
    if (id === 'fmt ') {
      let format = v.getUint16(body, true)
      const channels = v.getUint16(body + 2, true)
      const rate = v.getUint32(body + 4, true)
      const bits = v.getUint16(body + 14, true)
      // WAVE_FORMAT_EXTENSIBLE：実際の形式は SubFormat の先頭2バイト
      if (format === 0xfffe && size >= 26) format = v.getUint16(body + 24, true)
      fmt = { format, channels, rate, bits }
    } else if (id === 'data') {
      if (!fmt) throw new Error('WAV の形式情報（fmt）が見つかりません')
      const { format, channels, rate, bits } = fmt
      const bytes = bits / 8
      const end = Math.min(body + size, buf.byteLength)
      const frames = Math.floor((end - body) / (bytes * channels))
      const data = new Float32Array(frames)
      for (let i = 0; i < frames; i++) {
        const p = body + i * bytes * channels // 1チャンネル目だけを使う
        let s: number
        if (format === 3 && bits === 32) s = v.getFloat32(p, true)
        else if (format === 3 && bits === 64) s = v.getFloat64(p, true)
        else if (format === 1 && bits === 8) s = (v.getUint8(p) - 128) / 128
        else if (format === 1 && bits === 16) s = v.getInt16(p, true) / 32768
        else if (format === 1 && bits === 24) s = ((v.getUint8(p) | (v.getUint8(p + 1) << 8) | (v.getInt8(p + 2) << 16)) as number) / 8388608
        else if (format === 1 && bits === 32) s = v.getInt32(p, true) / 2147483648
        else throw new Error(`この WAV の形式（format ${format}、${bits} ビット）には対応していません`)
        data[i] = s
      }
      return { sampleRate: rate, data }
    }
    off = body + size + (size % 2)
  }
  throw new Error('WAV の音声データ（data）が見つかりません')
}

export function encodeWav(s: Sound): ArrayBuffer {
  const n = s.data.length
  const buf = new ArrayBuffer(44 + n * 2)
  const v = new DataView(buf)
  const put = (o: number, t: string) => [...t].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)))
  put(0, 'RIFF')
  v.setUint32(4, 36 + n * 2, true)
  put(8, 'WAVE')
  put(12, 'fmt ')
  v.setUint32(16, 16, true)
  v.setUint16(20, 1, true)
  v.setUint16(22, 1, true)
  v.setUint32(24, s.sampleRate, true)
  v.setUint32(28, s.sampleRate * 2, true)
  v.setUint16(32, 2, true)
  v.setUint16(34, 16, true)
  put(36, 'data')
  v.setUint32(40, n * 2, true)
  for (let i = 0; i < n; i++) {
    const x = Math.max(-1, Math.min(1, s.data[i]))
    v.setInt16(44 + i * 2, Math.round(x < 0 ? x * 32768 : x * 32767), true)
  }
  return buf
}
