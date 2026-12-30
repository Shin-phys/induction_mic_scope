// 1つの記録に入っている複数の山（コイル2個以上、くり返しの出し入れ）を見つけ、それぞれの「符号が変わる時刻」を読む。
// あわせて、通過時刻から重力加速度 g を求める。

export type PassEvent = {
  /** 符号が変わる位置（標本の番号、小数まで補間） */
  zeroAt: number
  maxAt: number
  minAt: number
  max: number
  min: number
}

/**
 * 平滑化した波形 y から山のまとまりを探す。
 * 1) |y| が「最大値 × frac」を超える標本を集め、gapMs 以上あいたところで別のまとまりに分ける
 * 2) まとまりの前後 padMs を含めた中で、いちばん大きい正の山と負の谷を選ぶ
 * 3) その間で符号が変わる点（いくつかあれば真ん中）を、直線で補間して読む
 */
export function findEvents(y: ArrayLike<number>, sr: number, frac = 0.25, gapMs = 20, padMs = 12): PassEvent[] {
  const n = y.length
  let peak = 0
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(y[i]))
  if (peak <= 0) return []
  const thr = peak * frac
  const gap = Math.round((gapMs / 1000) * sr)
  const pad = Math.round((padMs / 1000) * sr)
  const groups: [number, number][] = []
  for (let i = 0; i < n; i++) {
    if (Math.abs(y[i]) < thr) continue
    const last = groups[groups.length - 1]
    if (last && i - last[1] <= gap) last[1] = i
    else groups.push([i, i])
  }
  const out: PassEvent[] = []
  for (const [a0, b0] of groups) {
    const a = Math.max(0, a0 - pad)
    const b = Math.min(n - 1, b0 + pad)
    let maxAt = a
    let minAt = a
    for (let i = a; i <= b; i++) {
      if (y[i] > y[maxAt]) maxAt = i
      if (y[i] < y[minAt]) minAt = i
    }
    const lo = Math.min(maxAt, minAt)
    const hi = Math.max(maxAt, minAt)
    const zs: number[] = []
    for (let i = lo; i < hi; i++) if (Math.sign(y[i]) !== Math.sign(y[i + 1]) && y[i] !== y[i + 1]) zs.push(i)
    if (!zs.length) continue
    const z = zs[zs.length >> 1]
    const zeroAt = z + y[z] / (y[z] - y[z + 1])
    out.push({ zeroAt, maxAt, minAt, max: y[maxAt], min: y[minAt] })
  }
  return out
}

export type GFit = {
  g: number
  /** 各コイルについて、当てはめた式との時刻のずれ（秒）。測った時刻 − 式の時刻 */
  residuals: number[]
  method: 'height' | 'quadratic'
}

/**
 * 等間隔 d（m）に並んだコイルを通った時刻 times（秒）から g を求める。
 * - h（m、1つ目のコイルの中心から放した位置までの高さ。静かに放す）があれば：
 *   t_k = t0 + √(2(h + k d)) · u（u = 1/√g）は t0 と u について1次なので、最小二乗法で解く。コイル2個から使える。
 * - h がなければ：位置 x_k = k d と時刻の組に2次式 x = a + b t + (g/2) t² を当てはめる。コイル3個から使える。
 */
export function fitGravity(times: number[], d: number, h?: number | null): GFit | null {
  const n = times.length
  if (!(d > 0)) return null
  if (h != null && h >= 0) {
    if (n < 2) return null
    const s = times.map((_, k) => Math.sqrt(2 * (h + k * d)))
    // 最小二乗：t = t0 + u s
    const ms = s.reduce((a, b) => a + b, 0) / n
    const mt = times.reduce((a, b) => a + b, 0) / n
    let sxy = 0
    let sxx = 0
    for (let k = 0; k < n; k++) {
      sxy += (s[k] - ms) * (times[k] - mt)
      sxx += (s[k] - ms) ** 2
    }
    if (sxx <= 0) return null
    const u = sxy / sxx
    if (!(u > 0)) return null
    const t0 = mt - u * ms
    return { g: 1 / (u * u), residuals: times.map((t, k) => t - (t0 + u * s[k])), method: 'height' }
  }
  if (n < 3) return null
  // 時刻の基準を最初の時刻にして、2次式の最小二乗（正規方程式 3×3）
  const tt = times.map((t) => t - times[0])
  const S = [0, 0, 0, 0, 0]
  const T = [0, 0, 0]
  for (let k = 0; k < n; k++) {
    const x = k * d
    let p = 1
    for (let j = 0; j < 5; j++) {
      S[j] += p
      if (j < 3) T[j] += p * x
      p *= tt[k]
    }
  }
  const A = [
    [S[0], S[1], S[2]],
    [S[1], S[2], S[3]],
    [S[2], S[3], S[4]],
  ]
  const det3 = (m: number[][]) => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0])
  const D = det3(A)
  if (Math.abs(D) < 1e-30) return null
  const sub = (c: number) => A.map((r, i) => r.map((v, j) => (j === c ? T[i] : v)))
  const a = det3(sub(0)) / D
  const b = det3(sub(1)) / D
  const c = det3(sub(2)) / D
  const g = 2 * c
  // 時刻のずれ：位置のずれを、その時刻の速さで割って時刻に直す
  const residuals = tt.map((t, k) => {
    const x = a + b * t + c * t * t
    const v = b + 2 * c * t
    return v !== 0 ? (x - k * d) / v : 0
  })
  return { g, residuals, method: 'quadratic' }
}
