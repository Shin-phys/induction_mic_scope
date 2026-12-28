// 平滑化・雑音の見積もり

/** 中心をそろえた移動平均（n 標本、1 なら何もしない）。端は使える標本だけで平均する */
export function movingAverage(x: ArrayLike<number>, n: number): Float32Array {
  const len = x.length
  const out = new Float32Array(len)
  const w = Math.max(1, Math.round(n))
  if (w <= 1) {
    for (let i = 0; i < len; i++) out[i] = x[i]
    return out
  }
  const half = Math.floor(w / 2)
  // 累積和で計算する（倍精度）
  const cum = new Float64Array(len + 1)
  for (let i = 0; i < len; i++) cum[i + 1] = cum[i] + x[i]
  for (let i = 0; i < len; i++) {
    const a = Math.max(0, i - half)
    const b = Math.min(len, i - half + w)
    out[i] = (cum[b] - cum[a]) / (b - a)
  }
  return out
}

export function median(x: ArrayLike<number>): number {
  if (!x.length) return 0
  const s = Float64Array.from(x as ArrayLike<number>).sort()
  const m = s.length >> 1
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

/** 外れ値に強い標準偏差（中央値からの偏差の中央値 × 1.4826） */
export function robustSd(x: ArrayLike<number>): number {
  const m = median(x)
  const dev = new Float64Array(x.length)
  for (let i = 0; i < x.length; i++) dev[i] = Math.abs(x[i] - m)
  return 1.4826 * median(dev)
}

/** 静かな状態の記録から、平滑化した信号の雑音の幅と、トリガーのしきい値の目安を求める */
export function noiseLevel(x: ArrayLike<number>, smooth: number): { sd: number; threshold: number } {
  const y = movingAverage(x, smooth)
  const sd = robustSd(y)
  return { sd, threshold: Math.max(6 * sd, 0.003) }
}

/** 先頭から取り除く直流分（中央値） */
export const baseline = median
