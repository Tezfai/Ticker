import { crispPath } from './chart'
import { type Asset, ids, type Quote, stalePrice } from './crypto'

export function comparisonPartner(initial: Asset, prices: Map<Asset, Quote>, now: number) {
  const fallback = initial === 'bitcoin' ? 'ethereum' : 'bitcoin'
  const count = prices.get(initial)?.week.length
  const available = ids.filter((id) => {
    const q = prices.get(id)
    return id !== initial && q && !stalePrice(q, now)
  })
  // The catalog starts with BTC and ETH. Prefer a usable overlay when either is missing.
  return available.find((id) => prices.get(id)?.week.length === count) ?? available[0] ?? fallback
}

export type Pair = [number[], number[]]

export function compareCoins(first: Quote | undefined, second: Quote | undefined, now: number) {
  if (!first || !second)
    return { gap: null, reason: 'Missing a quote. Try another coin or refresh prices.' }
  if (stalePrice(first, now) || stalePrice(second, now))
    return { gap: null, reason: 'A quote is stale. Refresh prices to compare again.' }

  const gap =
    first.change24h === null || second.change24h === null
      ? null
      : first.change24h - second.change24h
  if (first.week.length < 2 || second.week.length < 2)
    return { gap, reason: 'Both coins need at least two samples for a chart.' }
  if (first.week.length !== second.week.length)
    return { gap, reason: 'The histories have different sample counts. An overlay could mislead.' }

  const index = (samples: number[]) =>
    samples.map((value) => ((value - samples[0]) / samples[0]) * 100)
  const pair: Pair = [index(first.week), index(second.week)]
  if (!pair.every((values) => values.every(Number.isFinite)))
    return { gap, reason: 'One history has invalid prices.' }
  return { gap, pair }
}

// The feed provides ordered observations without individual timestamps.
// Both lines share a percentage scale, including for two flat series.
export function comparisonPlot(pair: Pair, width: number, height: number) {
  const high = Math.max(...pair[0], ...pair[1])
  const low = Math.min(...pair[0], ...pair[1])
  const y = (value: number) =>
    high === low ? height / 2 : 8 + ((high - value) / (high - low)) * (height - 16)
  const lines = pair.map((series) => {
    const points = series.map((value, i) => ({
      x: 6 + (i / (series.length - 1)) * (width - 12),
      y: y(value),
    }))
    return { points, path: crispPath(points) }
  })
  return { high, low, zero: y(0), lines }
}
