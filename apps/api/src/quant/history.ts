import { hour } from './plan.js'

export const bucket = 300

/**
 * One five-minute record. `at` is when the bucket starts, but the prices are the last ones seen
 * inside it, so nothing here was knowable before `at + bucket`.
 * `buy` and `sell` are the average prices for a $1,000 order.
 */
export type Quote = {
  at: number
  bid: number
  ask: number
  buy: number
  sell: number
  /** False when the exchange repeated the previous record because no newer one existed. */
  fresh: boolean
}

/** Hourly view of one contract. Index i is the hour boundary `start + i * 3600`. NaN is missing. */
export type Series = {
  symbol: string
  start: number
  /** Latest valid quote known at the boundary. */
  bid: Float64Array
  ask: Float64Array
  /** First genuinely new quote from a bucket that begins at least five minutes after the boundary. */
  fillAt: Float64Array
  fillBid: Float64Array
  fillAsk: Float64Array
  buy: Float64Array
  sell: Float64Array
  /** Funding set at the boundary for the hour that follows: dollars per coin, then as a fraction. */
  funding: Float64Array
  rate: Float64Array
}

export const validQuote = (q: Pick<Quote, 'bid' | 'ask'>) => q.bid > 0 && q.ask > q.bid
export const priced = (q: Quote) => validQuote(q) && q.sell > 0 && q.sell <= q.bid && q.buy >= q.ask

const closeBuckets = 3
const fillBuckets = 5

export function emptySeries(symbol: string, start: number, length: number): Series {
  const column = () => new Float64Array(length).fill(Number.NaN)
  return {
    symbol,
    start,
    bid: column(),
    ask: column(),
    fillAt: column(),
    fillBid: column(),
    fillAsk: column(),
    buy: column(),
    sell: column(),
    funding: column(),
    rate: column(),
  }
}

/** Reduce ordered five-minute quotes to what a trader could know, and get, around each hour. */
export function toHourly(symbol: string, quotes: Quote[], start: number, length: number): Series {
  const series = emptySeries(symbol, start, length)
  const origin = start - closeBuckets * bucket
  const slots = new Int32Array(closeBuckets + (length * hour) / bucket + fillBuckets + 1).fill(-1)
  quotes.forEach((q, i) => {
    const slot = (q.at - origin) / bucket
    if (Number.isInteger(slot) && slot >= 0 && slot < slots.length && q.fresh) slots[slot] = i
  })
  for (let i = 0; i < length; i++) {
    const base = closeBuckets + (i * hour) / bucket
    for (let k = 1; k <= closeBuckets; k++) {
      const q = quotes[slots[base - k]]
      if (!q || !validQuote(q)) continue
      series.bid[i] = q.bid
      series.ask[i] = q.ask
      break
    }
    for (let k = 1; k <= fillBuckets; k++) {
      const q = quotes[slots[base + k]]
      if (!q || !priced(q)) continue
      series.fillAt[i] = q.at + bucket
      series.fillBid[i] = q.bid
      series.fillAsk[i] = q.ask
      series.buy[i] = q.buy
      series.sell[i] = q.sell
      break
    }
  }
  return series
}

/** First usable quote from a bucket starting no earlier than `earliest`, within the longest wait. */
export function nextQuote(quotes: Quote[], earliest: number, maxWait: number) {
  let low = 0
  let high = quotes.length
  while (low < high) {
    const middle = (low + high) >> 1
    if (quotes[middle].at < earliest) low = middle + 1
    else high = middle
  }
  for (let i = low; i < quotes.length && quotes[i].at + bucket <= earliest + maxWait; i++)
    if (quotes[i].fresh && priced(quotes[i])) return quotes[i]
}

export type Rate = { at: number; absolute: number; relative: number }

export function addFunding(series: Series, rates: Rate[]) {
  for (const { at, absolute, relative } of rates) {
    const i = (at - series.start) / hour
    if (!Number.isInteger(i) || i < 0 || i >= series.rate.length) continue
    series.funding[i] = absolute
    series.rate[i] = relative
  }
  return series
}

export const mid = (s: Series, i: number) => (s.bid[i] + s.ask[i]) / 2
export const timeAt = (s: Series, i: number) => s.start + i * hour
export const indexAt = (s: Series, at: number) => (at - s.start) / hour

/**
 * Funding received (positive) or paid (negative) by a long position between two times.
 * The exchange charges continuously at a rate fixed for each hour. When it published none for an
 * hour, a cost is carried forward from the last few hours and a receipt is not.
 */
export function fundingFor(s: Series, quantity: number, from: number, to: number) {
  let total = 0
  for (let i = Math.floor(indexAt(s, from)); timeAt(s, i) < to; i++) {
    const start = timeAt(s, i)
    const share = (Math.min(to, start + hour) - Math.max(from, start)) / hour
    if (share <= 0) continue
    let rate = s.funding[i]
    if (!Number.isFinite(rate)) {
      const last = [1, 2, 3].map((k) => s.funding[i - k]).find(Number.isFinite)
      rate = Math.max(0, last ?? 0)
    }
    total -= quantity * rate * share
  }
  return total
}
