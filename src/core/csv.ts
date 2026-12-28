// 波形の CSV の読み込みと書き出し。
// 読み込める形：Audio-Spectrum の書き出し（# sampleRate: 48000 の行、t_ms,amp）、
// 時刻と値の2列（t_ms か t_s の見出し、または見出しなし）、値だけの1列（sampleRate の行が必要）
import type { Sound } from './wav'

export function parseWaveCsv(text: string, fallbackRate = 48000): Sound {
  const lines = text.split(/\r?\n/)
  let rate: number | null = null
  const t: number[] = []
  const y: number[] = []
  let timeScale = 1e-3 // 既定は ms
  let cols = 0
  for (const raw of lines) {
    const line = raw.trim()
    if (!line) continue
    if (line.startsWith('#')) {
      const m = line.match(/sample\s*rate\s*[:=]\s*([\d.]+)/i)
      if (m) rate = Number(m[1])
      continue
    }
    const parts = line.split(/[,\t;]/).map((s) => s.trim())
    if (parts.some((p) => p !== '' && Number.isNaN(Number(p)))) {
      // 見出しの行
      const h = parts[0].toLowerCase()
      if (/\bt_?s\b|time.*\(s\)|^t$|sec/.test(h) && !/ms/.test(h)) timeScale = 1
      continue
    }
    const nums = parts.filter((p) => p !== '').map(Number)
    if (!nums.length) continue
    cols = Math.max(cols, nums.length)
    if (nums.length >= 2) {
      t.push(nums[0])
      y.push(nums[1])
    } else y.push(nums[0])
  }
  if (!y.length) throw new Error('CSV に数値のデータが見つかりません')
  if (rate === null && t.length >= 2) {
    const dt = ((t[t.length - 1] - t[0]) / (t.length - 1)) * timeScale
    if (dt > 0) rate = Math.round(1 / dt)
  }
  if (cols < 2 && rate === null) rate = fallbackRate
  return { sampleRate: rate ?? fallbackRate, data: Float32Array.from(y) }
}

/** 波形を CSV にする。smoothed（平滑化）と integral（∫ dt、相対値×ms）は、あれば列を足す */
export function toCsv(s: Sound, smoothed?: ArrayLike<number>, note = '', integral?: ArrayLike<number>): string {
  const out: string[] = ['# kind: waveform', `# sampleRate: ${s.sampleRate}`, '# source: induction_mic_scope']
  if (note) out.push(`# note: ${note.replace(/[\r\n]+/g, ' ')}`)
  out.push(['t_ms', 'amp', ...(smoothed ? ['smoothed'] : []), ...(integral ? ['integral_ms'] : [])].join(','))
  for (let i = 0; i < s.data.length; i++) {
    const row = [((i * 1000) / s.sampleRate).toFixed(6), s.data[i].toPrecision(6)]
    if (smoothed) row.push(smoothed[i].toPrecision(6))
    if (integral) row.push(integral[i].toPrecision(6))
    out.push(row.join(','))
  }
  return out.join('\n') + '\n'
}
