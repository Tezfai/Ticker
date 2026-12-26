import { z } from 'zod'
import { mid, type Series } from './history.js'
import { hour } from './plan.js'

// The building blocks of a reader's own strategy. Each one turns a coin's history into an answer
// for every hour, and no answer uses a price from after that hour.

const days = z.number().int().min(1).max(200)
const side = z.enum(['above', 'below'])
/** Hours in one bar. Longer bars finish at 00:00 UTC and every four hours from there. */
export const bar = z.union([z.literal(1), z.literal(4), z.literal(24)])

export const condition = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('move'),
    side: z.enum(['up', 'down']),
    pct: z.number().min(0.1).max(90),
    hours: z.number().int().min(1).max(2160),
  }),
  z.strictObject({ kind: z.literal('extreme'), side: z.enum(['high', 'low']), days }),
  z.strictObject({
    kind: z.literal('average'),
    side,
    days,
    /** How far beyond the average the price has to be. */
    pct: z.number().min(0).max(50),
  }),
  z.strictObject({ kind: z.literal('cross'), side, short: days, long: days }),
  z.strictObject({ kind: z.literal('rsi'), side, value: z.number().min(1).max(99), bar }),
  z.strictObject({ kind: z.literal('band'), side, days }),
  z.strictObject({ kind: z.literal('macd'), side, bar }),
  z.strictObject({
    kind: z.literal('streak'),
    side: z.enum(['up', 'down']),
    days: z.number().int().min(2).max(10),
  }),
  z.strictObject({ kind: z.literal('pace'), side: z.enum(['calm', 'wild']) }),
  z.strictObject({
    kind: z.literal('funding'),
    side: z.enum(['shorts', 'buyers']),
    /** Percent of the position paid over 24 hours. Zero accepts any amount. */
    pct: z.number().min(0).max(1),
  }),
  z.strictObject({ kind: z.literal('bitcoin'), side, days }),
  z.strictObject({ kind: z.literal('weekday'), day: z.number().int().min(0).max(6) }),
])
export type Condition = z.infer<typeof condition>

export const yes = 1
export const no = 0
/** Not enough history yet, or no price at this hour. */
export const unknown = -1

/** A lookback counts only when at least 95% of its hours have a value, as in the lab's rules. */
const coverage = 0.95

/** Price at each hour, carried across gaps of up to three hours. */
function closes(s: Series) {
  let last = Number.NaN
  let age = 0
  return s.bid.map((_, i) => {
    const now = mid(s, i)
    age = now > 0 ? 0 : age + 1
    if (now > 0) last = now
    return age <= 3 ? last : Number.NaN
  })
}

/** Average of the last `size` values, the current one included. */
function average(values: Float64Array, size: number) {
  const out = new Float64Array(values.length).fill(Number.NaN)
  let total = 0
  let seen = 0
  for (let i = 0; i < values.length; i++) {
    if (Number.isFinite(values[i])) {
      total += values[i]
      seen++
    }
    if (i >= size && Number.isFinite(values[i - size])) {
      total -= values[i - size]
      seen--
    }
    if (i >= size - 1 && seen >= coverage * size) out[i] = total / seen
  }
  return out
}

/** Highest price of the `size` hours before each one, or the lowest when `sign` is negative. */
function extremes(s: Series, size: number, sign: number) {
  const out = new Float64Array(s.bid.length).fill(Number.NaN)
  // Hours that could still be the extreme, best first. Each one enters and leaves once.
  const queue = new Int32Array(s.bid.length)
  let head = 0
  let tail = 0
  let seen = 0
  for (let i = 0; i < out.length; i++) {
    while (head < tail && queue[head] < i - size) head++
    if (i >= size && seen >= coverage * size) out[i] = mid(s, queue[head])
    const now = mid(s, i)
    if (now > 0) {
      while (tail > head && (now - mid(s, queue[tail - 1])) * sign >= 0) tail--
      queue[tail++] = i
      seen++
    }
    if (i >= size && mid(s, i - size) > 0) seen--
  }
  return out
}

/** Give each finished bar to `next`, and keep its answer until another bar finishes. */
function onBars(s: Series, price: Float64Array, size: number, next: (price: number) => number) {
  const first = s.start / hour
  let answer = Number.NaN
  return price.map((value, i) => {
    if ((first + i) % size === 0 && value > 0) answer = next(value)
    return answer
  })
}

/** Wilder's relative strength index over 14 bars: 0 after only falls, 100 after only rises. */
function strength() {
  const size = 14
  let last = Number.NaN
  let count = 0
  let up = 0
  let down = 0
  return (price: number) => {
    const change = price - last
    last = price
    if (Number.isNaN(change)) return Number.NaN
    count++
    // The first 14 changes form a plain average. Later ones are blended in.
    const keep = count <= size ? (count - 1) / count : (size - 1) / size
    up = up * keep + Math.max(0, change) * (1 - keep)
    down = down * keep + Math.max(0, -change) * (1 - keep)
    if (count < size) return Number.NaN
    return up + down > 0 ? (100 * up) / (up + down) : 50
  }
}

/** Exponential average, started from a plain average of its first `size` values. */
function exponential(size: number) {
  let count = 0
  let value = 0
  return (next: number) => {
    count++
    value += (next - value) * (count <= size ? 1 / count : 2 / (size + 1))
    return count < size ? Number.NaN : value
  }
}

/** The usual 12, 26 and 9 bar MACD, as the distance from its signal line. */
function momentum() {
  const fast = exponential(12)
  const slow = exponential(26)
  const signal = exponential(9)
  return (price: number) => {
    const line = fast(price) - slow(price)
    return Number.isNaN(line) ? line : line - signal(line)
  }
}

/** Days in a row with a higher close, or with a lower one when negative. */
function streak() {
  let last = Number.NaN
  let run = 0
  return (price: number) => {
    if (price > last) run = Math.max(0, run) + 1
    else if (price < last) run = Math.min(0, run) - 1
    else run = 0
    last = price
    return run
  }
}

/** Hours of history a condition reads. */
export function lookback(c: Condition): number {
  switch (c.kind) {
    case 'move':
      return c.hours
    case 'cross':
      return c.long * 24
    // Smoothed averages never forget completely. These spans hold nearly all of their weight.
    case 'rsi':
      return c.bar * 42
    case 'macd':
      return c.bar * 35
    case 'pace':
      return 90 * 24
    case 'funding':
      return 24
    case 'weekday':
      return 0
    default:
      return c.days * 24
  }
}

const upper = new Set(['up', 'high', 'above', 'wild', 'buyers'])

/** How far a condition is past its line at each hour. Above zero means it is true. */
function distance(c: Condition, s: Series, bitcoin: Series): (i: number) => number {
  // Day 0 was a Thursday.
  if (c.kind === 'weekday')
    return (i) => ((Math.floor((s.start / hour + i) / 24) + 4) % 7 === c.day ? 1 : -1)
  if (c.kind === 'bitcoin')
    return distance({ kind: 'average', side: c.side, days: c.days, pct: 0 }, bitcoin, bitcoin)

  const price = closes(s)
  const sign = upper.has(c.side) ? 1 : -1
  switch (c.kind) {
    case 'move':
      // The nudge lets a move of exactly 5% count as 5%.
      return (i) => sign * (price[i] / price[i - c.hours] - 1) - c.pct / 100 + 1e-12
    case 'extreme': {
      const edge = extremes(s, c.days * 24, sign)
      return (i) => sign * (price[i] - edge[i])
    }
    case 'average': {
      const line = average(price, c.days * 24)
      return (i) => sign * (price[i] - line[i] * (1 + (sign * c.pct) / 100))
    }
    case 'cross': {
      const [short, long] = [c.short, c.long].map((n) => average(price, n * 24))
      return (i) => sign * (short[i] - long[i])
    }
    case 'rsi': {
      const value = onBars(s, price, c.bar, strength())
      return (i) => sign * (value[i] - c.value)
    }
    case 'band': {
      // Measured from the first price, so squaring large prices loses no precision.
      const base = price.find((p) => p > 0) ?? 0
      const from = price.map((p) => p - base)
      const middle = average(from, c.days * 24)
      const squares = average(
        from.map((p) => p * p),
        c.days * 24,
      )
      return (i) =>
        sign * (from[i] - middle[i]) - 2 * Math.sqrt(Math.max(0, squares[i] - middle[i] ** 2))
    }
    case 'macd': {
      const gap = onBars(s, price, c.bar, momentum())
      return (i) => sign * gap[i]
    }
    case 'streak': {
      const run = onBars(s, price, 24, streak())
      return (i) => sign * run[i] - c.days + 0.5
    }
    case 'pace': {
      const squares = price.map((p, i) => Math.log(p / price[i - 1]) ** 2)
      const week = average(squares, 7 * 24)
      const quarter = average(squares, 90 * 24)
      return (i) => sign * (week[i] - quarter[i])
    }
    case 'funding': {
      // The rate for the hour that starts now is set at this moment, so it cannot be used yet.
      const paid = average(s.rate, 24)
      return (i) => sign * paid[i - 1] * 2400 - c.pct
    }
  }
}

/** One answer per hour. An hour without a price has none, because nothing could be decided. */
export function answers(c: Condition, s: Series, bitcoin: Series) {
  const past = distance(c, s, bitcoin)
  const out = new Int8Array(s.bid.length).fill(unknown)
  for (let i = 0; i < out.length; i++) {
    if (!(mid(s, i) > 0)) continue
    const by = past(i)
    if (!Number.isNaN(by)) out[i] = by > 0 ? yes : no
  }
  return out
}

/** Join several conditions. A missing answer counts only when it could still change the result. */
export function combine(list: Int8Array[], all: boolean) {
  const settled = all ? no : yes
  return list[0].map((_, i) => {
    let result = all ? yes : no
    for (const one of list) {
      if (one[i] === settled) return settled
      if (one[i] === unknown) result = unknown
    }
    return result
  })
}
