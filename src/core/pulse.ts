// 波形の中のいちばん大きい正の山と負の谷、その間で符号が変わる時刻を探す
export type Pulse = {
  maxAt: number
  max: number
  minAt: number
  min: number
  /** 2つの極値の間で符号が変わる位置（標本の番号、補間した小数）。見つからなければ null */
  zeroAt: number | null
}

export function findPulse(y: ArrayLike<number>, from = 0, to = y.length): Pulse | null {
  if (to - from < 3) return null
  let maxAt = from
  let minAt = from
  for (let i = from; i < to; i++) {
    if (y[i] > y[maxAt]) maxAt = i
    if (y[i] < y[minAt]) minAt = i
  }
  const a = Math.min(maxAt, minAt)
  const b = Math.max(maxAt, minAt)
  // 2つの極値の真ん中にいちばん近い、符号の変わり目
  let zeroAt: number | null = null
  let best = Infinity
  const mid = (a + b) / 2
  for (let i = a; i < b; i++) {
    if ((y[i] <= 0 && y[i + 1] > 0) || (y[i] >= 0 && y[i + 1] < 0)) {
      const z = i + y[i] / (y[i] - y[i + 1])
      if (Math.abs(z - mid) < best) {
        best = Math.abs(z - mid)
        zeroAt = z
      }
    }
  }
  return { maxAt, max: y[maxAt], minAt, min: y[minAt], zeroAt }
}
