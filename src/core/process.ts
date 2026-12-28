// 解析の前処理と読み取り：電源の雑音（50／60 Hz）の除去、マイク入力のハイパスの補正、積分、山の面積

// ---------- 50／60 Hz の除去 ----------
// 電源の雑音は、ほぼ一定の周波数・振幅で続く。そこで f, 2f, 3f の正弦波を最小二乗法で当てはめて差し引く。
// 磁石の山の部分は当てはめから外すので、山の形はほとんど変わらない（ノッチフィルターでは山も削れてしまう）。

const HARM = 3

/** 6×6 などの小さな連立1次方程式（ガウスの消去法、部分ピボット） */
function solve(a: number[][], b: number[]): number[] | null {
  const n = b.length
  const m = a.map((r, i) => [...r, b[i]])
  for (let c = 0; c < n; c++) {
    let p = c
    for (let r = c + 1; r < n; r++) if (Math.abs(m[r][c]) > Math.abs(m[p][c])) p = r
    if (Math.abs(m[p][c]) < 1e-12) return null
    ;[m[c], m[p]] = [m[p], m[c]]
    for (let r = 0; r < n; r++) {
      if (r === c) continue
      const f = m[r][c] / m[c][c]
      for (let k = c; k <= n; k++) m[r][k] -= f * m[c][k]
    }
  }
  return m.map((r, i) => r[n] / r[i])
}

/** 区間 [a, b) で、重み w が 1 の標本だけを使って、周波数 f の高調波を当てはめる。当てはめた係数と、説明できた量（Σ当てはめ²）を返す */
function fitHarm(x: ArrayLike<number>, w: Uint8Array, a: number, b: number, f: number, sr: number) {
  const K = 2 * HARM
  const ata = Array.from({ length: K }, () => new Array<number>(K).fill(0))
  const atb = new Array<number>(K).fill(0)
  const row = new Array<number>(K)
  const dw = (2 * Math.PI * f) / sr
  for (let i = a; i < b; i++) {
    if (!w[i]) continue
    for (let h = 0; h < HARM; h++) {
      const ph = (h + 1) * dw * i
      row[2 * h] = Math.cos(ph)
      row[2 * h + 1] = Math.sin(ph)
    }
    const v = x[i]
    for (let r = 0; r < K; r++) {
      atb[r] += row[r] * v
      for (let c = r; c < K; c++) ata[r][c] += row[r] * row[c]
    }
  }
  for (let r = 0; r < K; r++) for (let c = 0; c < r; c++) ata[r][c] = ata[c][r]
  const coef = solve(ata, atb)
  if (!coef) return null
  let gain = 0
  for (let r = 0; r < K; r++) gain += coef[r] * atb[r]
  return { coef, gain }
}

function evalHarm(coef: number[], i: number, f: number, sr: number) {
  const dw = (2 * Math.PI * f) / sr
  let v = 0
  for (let h = 0; h < HARM; h++) {
    const ph = (h + 1) * dw * i
    v += coef[2 * h] * Math.cos(ph) + coef[2 * h + 1] * Math.sin(ph)
  }
  return v
}

function robustSdOf(x: ArrayLike<number>) {
  const a = Float64Array.from(x as ArrayLike<number>, Math.abs).sort()
  return 1.4826 * (a[a.length >> 1] ?? 0)
}

/**
 * 商用電源の雑音（f0 とその2倍・3倍）を差し引く。
 * 1) 実際の周波数を f0 ± 0.5 Hz で探す　2) 山（大きくはずれた標本）を除いて当てはめ直す　3) 0.5 秒ごとの区間で当てはめて差し引く
 */
export function removeHum(x: ArrayLike<number>, sr: number, f0: 50 | 60): Float32Array {
  const n = x.length
  const out = Float32Array.from(x as ArrayLike<number>)
  if (n < (sr / f0) * 3) return out
  const w = new Uint8Array(n).fill(1)
  // 長い記録は間引いて周波数を探す（速さのため）
  const step = Math.max(1, Math.floor(n / 48000))
  const sub = step > 1 ? Float32Array.from({ length: Math.floor(n / step) }, (_, i) => x[i * step]) : out
  const ws = new Uint8Array(sub.length).fill(1)
  let fBest: number = f0
  for (let pass = 0; pass < 2; pass++) {
    let best = -1
    const span = pass === 0 ? 0.5 : 0.04
    const d = pass === 0 ? 0.04 : 0.004
    const c = fBest
    for (let f = c - span; f <= c + span + 1e-9; f += d) {
      const r = fitHarm(sub, ws, 0, sub.length, f, sr / step)
      if (r && r.gain > best) {
        best = r.gain
        fBest = f
      }
    }
  }
  // 山を外す：当てはめの残りが雑音の 5 倍を超えた標本と、その前後 2 ms
  const block = Math.max(Math.round(0.5 * sr), Math.round((sr / f0) * 5))
  const residual = (mask: Uint8Array) => {
    const res = new Float32Array(n)
    for (let a = 0; a < n; a += block) {
      const b = Math.min(n, a + block)
      // 端の短い区間は、前の区間と合わせる
      const aa = b - a < block / 2 && a > 0 ? Math.max(0, b - block) : a
      const r = fitHarm(x, mask, aa, b, fBest, sr)
      for (let i = a; i < b; i++) res[i] = x[i] - (r ? evalHarm(r.coef, i, fBest, sr) : 0)
    }
    return res
  }
  let res = residual(w)
  for (let it = 0; it < 2; it++) {
    let peak = 0
    for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(res[i]))
    const lim = Math.max(5 * robustSdOf(res), 0.02 * peak, 1e-6)
    const pad = Math.round(0.002 * sr)
    w.fill(1)
    for (let i = 0; i < n; i++) {
      if (Math.abs(res[i]) > lim) {
        for (let j = Math.max(0, i - pad); j <= Math.min(n - 1, i + pad); j++) w[j] = 0
      }
    }
    res = residual(w)
  }
  return res
}

// ---------- 積分 ----------

/** 台形公式による ∫ y dt（時間の単位は ms）。先頭を 0 とする */
export function cumInt(y: ArrayLike<number>, sr: number): Float64Array {
  const out = new Float64Array(y.length)
  const h = 1000 / sr
  for (let i = 1; i < y.length; i++) out[i] = out[i - 1] + 0.5 * (y[i - 1] + y[i]) * h
  return out
}

// ---------- ハイパスの補正 ----------

/** 1次のハイパス（時定数 tau 秒）を差分でかける。テストと説明用 */
export function highPass(x: ArrayLike<number>, sr: number, tau: number): Float32Array {
  const out = new Float32Array(x.length)
  const a = tau / (tau + 1 / sr)
  for (let i = 1; i < x.length; i++) out[i] = a * (out[i - 1] + x[i] - x[i - 1])
  return out
}

/**
 * ハイパスの逆：x = y + (1/τ)∫y dt。
 * 1次ハイパス dy/dt = dx/dt − y/τ を x について解いたもの。差分のハイパス（highPass）に対しては正確に元へ戻る
 */
export function hpCorrect(y: ArrayLike<number>, sr: number, tau: number): Float32Array {
  const out = new Float32Array(y.length)
  const k = 1 / (tau * sr)
  let s = 0
  for (let i = 0; i < y.length; i++) {
    if (i > 0) s += y[i]
    out[i] = y[i] + k * s
  }
  return out
}

// τ を自動で探す方法（補正後の波形や ∫x dt が山のすそで 0 になる τ）も試したが、
// 実際に近い雑音（山の約 1/30）では答えが大きくばらつき、ハイパスのない波形でも τ が見つかってしまった。
// 双極子の起電力はすそが長く（距離の4乗で減る）、すそが 0 という前提が成り立たないため。そこで τ は手で合わせる。

// ---------- 山の面積 ----------

export type Lobe = { from: number; to: number; area: number }

/** 位置 at の山（または谷）を、符号が変わるところまで左右に広げ、その面積（相対値×ms）を求める */
export function lobeAt(y: ArrayLike<number>, sr: number, at: number): Lobe {
  const sgn = Math.sign(y[at]) || 1
  let a = at
  let b = at
  while (a > 0 && Math.sign(y[a - 1]) === sgn) a--
  while (b < y.length - 1 && Math.sign(y[b + 1]) === sgn) b++
  let area = 0
  const h = 1000 / sr
  for (let i = a; i <= b; i++) area += y[i] * h
  return { from: a, to: b, area }
}
