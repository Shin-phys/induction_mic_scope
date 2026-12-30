import { describe, expect, it } from 'vitest'
import { parseWaveCsv, toCsv } from './csv'
import { movingAverage, noiseLevel, robustSd } from './filters'
import { findPulse } from './pulse'
import { Ring } from './ring'
import { TriggerRecorder } from './trigger'
import { encodeWav, parseWav } from './wav'
import { findEvents, fitGravity } from './events'
import { cumInt, highPass, hpCorrect, lobeAt, removeHum } from './process'

// 疑似乱数（再現できるように）
function rng(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 2 ** 32
  }
}
const gaussNoise = (n: number, sd: number, seed = 1) => {
  const r = rng(seed)
  return Float32Array.from({ length: n }, () => sd * Math.sqrt(-2 * Math.log(r() + 1e-12)) * Math.cos(2 * Math.PI * r()))
}
/** 磁石がコイルの中心を時刻 t0 に通るときの起電力の形（双極子、一定の速さ） */
const dipolePulse = (n: number, sr: number, t0: number, width: number, amp: number) =>
  Float32Array.from({ length: n }, (_, i) => {
    const x = (i / sr - t0) / width
    return (amp * x) / (1 + x * x) ** 2.5
  })

describe('Ring', () => {
  it('古いものから順に上書きし、通し番号で取り出せる', () => {
    const r = new Ring(5)
    r.push(Float32Array.from([0, 1, 2]))
    r.push(Float32Array.from([3, 4, 5, 6]))
    expect(r.total).toBe(7)
    expect(r.start).toBe(2)
    expect([...r.slice(0, 7)]).toEqual([2, 3, 4, 5, 6])
    expect([...r.slice(4, 6)]).toEqual([4, 5])
  })
  it('容量より長い塊も受け取れる', () => {
    const r = new Ring(3)
    r.push(Float32Array.from([1, 2, 3, 4, 5]))
    expect([...r.slice(0, 5)]).toEqual([3, 4, 5])
  })
})

describe('filters', () => {
  it('移動平均は定数を変えず、ノイズを小さくする', () => {
    expect([...movingAverage([2, 2, 2, 2, 2], 3)]).toEqual([2, 2, 2, 2, 2])
    const n = gaussNoise(20000, 0.01)
    expect(robustSd(movingAverage(n, 48))).toBeLessThan(robustSd(n) / 4)
  })
  it('雑音の幅から、しきい値の目安を出す', () => {
    const { sd, threshold } = noiseLevel(gaussNoise(48000, 0.005), 48)
    expect(sd).toBeGreaterThan(0)
    expect(threshold).toBeCloseTo(Math.max(6 * sd, 0.003), 9)
  })
})

describe('TriggerRecorder', () => {
  const sr = 48000
  it('しきい値を超えた点の前後を、指定どおりの長さで切り出す', () => {
    const ring = new Ring(sr * 3)
    const tr = new TriggerRecorder(ring, { threshold: 0.02, pre: 0.2 * sr, post: 0.8 * sr, smooth: 48 })
    tr.arm()
    const sig = dipolePulse(sr * 3, sr, 1.5, 0.003, 0.5)
    const noise = gaussNoise(sr * 3, 0.002, 7)
    let cap = null
    for (let i = 0; i < sig.length; i += 1024) {
      const chunk = new Float32Array(Math.min(1024, sig.length - i))
      for (let k = 0; k < chunk.length; k++) chunk[k] = sig[i + k] + noise[i + k]
      ring.push(chunk)
      cap = cap ?? tr.feed(chunk)
    }
    expect(cap).not.toBeNull()
    expect(cap!.data.length).toBe(sr) // 0.2 s + 0.8 s
    expect(cap!.triggerAt).toBe(0.2 * sr)
    expect(tr.armed).toBe(false)
    // 超えた点は、パルスの山の手前（中心の 1.5 s より前、0.01 s 以内）
    const pulse = findPulse(movingAverage(cap!.data, 48))!
    expect(pulse.zeroAt).not.toBeNull()
    const zeroInRec = pulse.zeroAt! - cap!.triggerAt
    expect(zeroInRec).toBeGreaterThan(0)
    expect(zeroInRec).toBeLessThan(0.01 * sr)
  })
  it('雑音だけでは反応しない', () => {
    const ring = new Ring(sr)
    const tr = new TriggerRecorder(ring, { threshold: 0.02, pre: 100, post: 100, smooth: 48 })
    tr.arm()
    const n = gaussNoise(sr, 0.002, 3)
    ring.push(n)
    expect(tr.feed(n)).toBeNull()
    expect(tr.waiting).toBe(true)
  })
})

describe('findPulse', () => {
  it('双極子の波形の極値と、中心を通る時刻を見つける', () => {
    const sr = 48000
    const y = dipolePulse(sr / 10, sr, 0.05, 0.004, 1)
    const p = findPulse(y)!
    expect(p.max).toBeGreaterThan(0)
    expect(p.min).toBeLessThan(0)
    expect(Math.abs(p.zeroAt! / sr - 0.05)).toBeLessThan(2 / sr)
    // 極値は中心から ±width/2 のところ
    expect(Math.abs(p.maxAt / sr - 0.052)).toBeLessThan(3 / sr)
    expect(Math.abs(p.minAt / sr - 0.048)).toBeLessThan(3 / sr)
  })
})

describe('WAV', () => {
  it('16 ビットで書いて読むと、量子化の誤差の範囲で元に戻る', () => {
    const data = Float32Array.from({ length: 1000 }, (_, i) => 0.5 * Math.sin(i / 10))
    const back = parseWav(encodeWav({ sampleRate: 44100, data }))
    expect(back.sampleRate).toBe(44100)
    expect(back.data.length).toBe(1000)
    for (let i = 0; i < 1000; i += 37) expect(Math.abs(back.data[i] - data[i])).toBeLessThan(1 / 32000)
  })
  it('WAV でないものは、わかる言葉で断る', () => {
    expect(() => parseWav(new ArrayBuffer(20))).toThrow('WAV ファイルではありません')
  })
})

describe('CSV', () => {
  it('Audio-Spectrum の書き出しを読める', () => {
    const text = '# kind: waveform\n# sampleRate: 48000\n# windowSec: 1\nt_ms,amp\n0.000000,0.1\n0.020833,0.2\n0.041667,-0.3\n'
    const s = parseWaveCsv(text)
    expect(s.sampleRate).toBe(48000)
    expect([...s.data].map((v) => Number(v.toFixed(3)))).toEqual([0.1, 0.2, -0.3])
  })
  it('sampleRate の行がなければ、時刻の列から求める（秒の見出しも）', () => {
    expect(parseWaveCsv('t_ms,amp\n0,1\n0.1,2\n0.2,3\n').sampleRate).toBe(10000)
    expect(parseWaveCsv('t_s,v\n0,1\n0.001,2\n0.002,3\n').sampleRate).toBe(1000)
  })
  it('書き出したものを読み直すと同じになる', () => {
    const data = Float32Array.from([0.001, -0.25, 0.5])
    const s = parseWaveCsv(toCsv({ sampleRate: 48000, data }, data, 'テスト'))
    expect(s.sampleRate).toBe(48000)
    expect([...s.data]).toEqual([...data])
  })
})

describe('前処理と読み取り', () => {
  const sr = 48000
  const n = sr // 1 秒
  const pulse = dipolePulse(n, sr, 0.3, 0.004, 0.1)
  const maxAbsDiff = (a: ArrayLike<number>, b: ArrayLike<number>, from = 0, to = a.length) => {
    let m = 0
    for (let i = from; i < to; i++) m = Math.max(m, Math.abs(a[i] - b[i]))
    return m
  }

  it('50 Hz とその倍の雑音を落とし、山の形はほとんど変えない', () => {
    const hum = Float32Array.from({ length: n }, (_, i) => 0.02 * Math.sin((2 * Math.PI * 50 * i) / sr + 0.3) + 0.008 * Math.sin((2 * Math.PI * 150 * i) / sr))
    const mixed = Float32Array.from(pulse, (v, i) => v + hum[i])
    const out = removeHum(mixed, sr, 50)
    // 端の過渡を除いた区間で比べる
    const peak = Array.from(pulse).reduce((m, v) => Math.max(m, Math.abs(v)), 0)
    expect(maxAbsDiff(out, pulse)).toBeLessThan(0.05 * peak)
    // 雑音だけなら、ほぼ消える
    const onlyHum = removeHum(hum, sr, 50)
    expect(maxAbsDiff(onlyHum, new Float32Array(n))).toBeLessThan(0.001)
  })

  it('電源の周波数が少しずれていても、雑音の振幅が大きくても落とせる', () => {
    const hum = Float32Array.from({ length: n }, (_, i) => 0.05 * Math.sin((2 * Math.PI * 50.08 * i) / sr) + 0.01 * Math.cos((2 * Math.PI * 100.16 * i) / sr))
    const nz = gaussNoise(n, 0.001, 3)
    const mixed = Float32Array.from(pulse, (v, i) => v + hum[i] + nz[i])
    const out = removeHum(mixed, sr, 50)
    const clean = Float32Array.from(pulse, (v, i) => v + nz[i])
    expect(maxAbsDiff(out, clean)).toBeLessThan(0.004)
  })

  it('60 Hz を選べば 60 Hz が落ちる', () => {
    const hum = Float32Array.from({ length: n }, (_, i) => 0.02 * Math.sin((2 * Math.PI * 60 * i) / sr))
    expect(maxAbsDiff(removeHum(hum, sr, 60), new Float32Array(n), 0.1 * sr, 0.9 * sr)).toBeLessThan(0.002)
  })

  it('ハイパスをかけた波形に同じ τ で補正をかけると元に戻る', () => {
    for (const tau of [0.003, 0.02, 0.1]) {
      expect(maxAbsDiff(hpCorrect(highPass(pulse, sr, tau), sr, tau), pulse)).toBeLessThan(1e-4)
    }
  })

  it('通り抜ける山では、正の山と負の谷の面積が等しく、積分は 0 に戻る', () => {
    const p = findPulse(pulse)!
    const pos = lobeAt(pulse, sr, p.maxAt)
    const neg = lobeAt(pulse, sr, p.minAt)
    expect(pos.area).toBeGreaterThan(0)
    expect(Math.abs(pos.area + neg.area) / pos.area).toBeLessThan(0.01)
    const I = cumInt(pulse, sr)
    expect(Math.abs(I[n - 1]) / pos.area).toBeLessThan(0.01)
    // 積分の最大は、符号が変わる時刻にある
    let at = 0
    for (let i = 0; i < n; i++) if (Math.abs(I[i]) > Math.abs(I[at])) at = i
    expect(Math.abs(at - p.zeroAt!)).toBeLessThan(5)
  })
})

describe('複数の山と g', () => {
  const sr = 48000
  const g = 9.8
  const d = 0.09
  const h = 0.095
  // 静かに放した磁石が、h 下の1つ目のコイルから d ごとに3つのコイルを通る時刻（放した時刻 = 0.1 s）
  const truth = [0, 1, 2].map((k) => 0.1 + Math.sqrt((2 * (h + k * d)) / g))

  it('h を使うと、コイル2個でも3個でも g = 9.8 が戻る', () => {
    expect(fitGravity(truth.slice(0, 2), d, h)!.g).toBeCloseTo(9.8, 6)
    const f = fitGravity(truth, d, h)!
    expect(f.g).toBeCloseTo(9.8, 6)
    expect(Math.max(...f.residuals.map(Math.abs))).toBeLessThan(1e-9)
  })

  it('h がなくても、コイル3個以上の2次式で g = 9.8 が戻る（4個でも）', () => {
    expect(fitGravity(truth, d)!.g).toBeCloseTo(9.8, 6)
    const four = [0, 1, 2, 3].map((k) => 0.1 + Math.sqrt((2 * (h + k * d)) / g))
    const f = fitGravity(four, d)!
    expect(f.g).toBeCloseTo(9.8, 6)
    expect(Math.max(...f.residuals.map(Math.abs))).toBeLessThan(1e-9)
    expect(fitGravity(truth.slice(0, 2), d)).toBeNull()
  })

  it('1つ目のコイルだけ遅れると、ずれ（測った − 式）の符号に出る', () => {
    const late = [...truth]
    late[0] -= 0.003 // 1つ目の通過が 3 ms 早く記録された＝その後の区間が長く見える
    const f = fitGravity(late, d, h)!
    expect(f.residuals[0]).toBeLessThan(0)
  })

  it('3つのコイルを通った波形から、3つの通過時刻を読む（雑音・符号の反転があっても）', () => {
    const n = Math.round(0.6 * sr)
    const nz = gaussNoise(n, 0.002, 11)
    const y = new Float32Array(n)
    truth.forEach((tc, k) => {
      const p = dipolePulse(n, sr, tc, 0.004 - 0.0006 * k, 0.1 + 0.05 * k)
      for (let i = 0; i < n; i++) y[i] += (k === 1 ? -1 : 1) * p[i]
    })
    for (let i = 0; i < n; i++) y[i] += nz[i]
    const ev = findEvents(movingAverage(y, 48), sr)
    expect(ev.length).toBe(3)
    ev.forEach((e, k) => expect(Math.abs(e.zeroAt / sr - truth[k])).toBeLessThan(2e-4))
    const f = fitGravity(
      ev.map((e) => e.zeroAt / sr),
      d,
      h,
    )!
    expect(Math.abs(f.g - 9.8)).toBeLessThan(0.15)
  })
})
