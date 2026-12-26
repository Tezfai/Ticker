export const sum = (values: readonly number[]) => values.reduce((a, b) => a + b, 0)
export const mean = (values: readonly number[]) => sum(values) / values.length

export function deviation(values: readonly number[]) {
  if (values.length < 2) return Number.NaN
  const m = mean(values)
  return Math.sqrt(sum(values.map((v) => (v - m) ** 2)) / (values.length - 1))
}

/** Linear interpolation between order statistics, the default in R and NumPy. */
export function quantile(values: readonly number[], p: number) {
  if (!values.length) return Number.NaN
  const sorted = [...values].sort((a, b) => a - b)
  const position = (sorted.length - 1) * p
  const low = Math.floor(position)
  const high = Math.ceil(position)
  return sorted[low] + (sorted[high] - sorted[low]) * (position - low)
}

export function normalCdf(x: number) {
  if (x < -8) return 0
  if (x > 8) return 1
  let term = x
  let total = x
  for (let i = 3; Math.abs(term) > 1e-17; i += 2) {
    term *= (x * x) / i
    total += term
  }
  return 0.5 + (total * Math.exp((-x * x) / 2)) / Math.sqrt(2 * Math.PI)
}

export function normalQuantile(p: number) {
  if (!(p > 0 && p < 1)) return Number.NaN
  let low = -8
  let high = 8
  for (let i = 0; i < 80; i++) {
    const middle = (low + high) / 2
    if (normalCdf(middle) < p) low = middle
    else high = middle
  }
  return (low + high) / 2
}

/** The score a rule must beat rises with every rule ever tried, including the failures. */
export function luckBar(trials: number) {
  if (!Number.isInteger(trials) || trials < 1) return Number.NaN
  if (trials === 1) return 3
  const g = 0.5772156649
  return Math.max(
    3,
    (1 - g) * normalQuantile(1 - 1 / trials) + g * normalQuantile(1 - 1 / (trials * Math.E)),
  )
}

/** Newey-West standard error of the mean. It allows for neighbouring days moving together. */
export function standardError(values: readonly number[], lag: number) {
  const n = values.length
  if (n <= lag + 1) return Number.NaN
  const m = mean(values)
  const covariance = (k: number) => {
    let total = 0
    for (let i = k; i < n; i++) total += (values[i] - m) * (values[i - k] - m)
    return total / n
  }
  let variance = covariance(0)
  for (let k = 1; k <= lag; k++) variance += 2 * (1 - k / (lag + 1)) * covariance(k)
  return variance > 1e-18 ? Math.sqrt(variance / n) : Number.NaN
}

export const tStatistic = (values: readonly number[], lag: number) =>
  mean(values) / standardError(values, lag)

export function correlation(a: readonly number[], b: readonly number[]) {
  const [ma, mb] = [mean(a), mean(b)]
  const shared = sum(a.map((v, i) => (v - ma) * (b[i] - mb))) / (a.length - 1)
  return shared / (deviation(a) * deviation(b))
}

/** Largest fall from a previous high, as a percentage. */
export function maxDrawdown(equity: readonly number[]) {
  let peak = equity[0]
  let worst = 0
  for (const value of equity) {
    peak = Math.max(peak, value)
    worst = Math.max(worst, 1 - value / peak)
  }
  return worst * 100
}

/** Small seeded generator (mulberry32), so every resample can be repeated exactly. */
export function random(seed: number) {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
