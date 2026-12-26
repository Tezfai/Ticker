import { mid, type Series } from './history.js'
import { hour } from './plan.js'
import { deviation, mean } from './stats.js'

const week = 168
/** A lookback counts only when at least 95% of its hours have a price. */
const coverage = 0.95

/**
 * True when the price at `i` is beyond every price in the `hours` before it. Stops at the first
 * price that settles the answer, which is what keeps years of history quick to replay.
 */
function beyond(s: Series, i: number, hours: number, side: 1 | -1) {
  const now = mid(s, i)
  if (i < hours || !(now > 0)) return false
  let seen = 0
  for (let k = i - 1; k >= i - hours; k--) {
    const value = mid(s, k)
    if ((now - value) * side <= 0) return false
    if (value > 0) seen++
  }
  return seen >= coverage * hours
}

function highest(s: Series, i: number, hours: number) {
  let top = 0
  for (let k = Math.max(0, i - hours); k < i; k++) if (mid(s, k) > top) top = mid(s, k)
  return top
}

/** Standard deviation of the hourly moves over the seven days ending at `i`. */
export function hourlyMove(s: Series, i: number) {
  if (i < week) return Number.NaN
  const moves: number[] = []
  let previous = mid(s, i - week)
  for (let k = i - week + 1; k <= i; k++) {
    const value = mid(s, k)
    if (previous > 0 && value > 0) moves.push(Math.log(value / previous))
    previous = value
  }
  return moves.length >= coverage * week ? deviation(moves) : Number.NaN
}

/** Protective stop: twice the coin's typical daily move below the price, between 2% and 20%. */
export function stopFor(s: Series, i: number) {
  const distance = 2 * hourlyMove(s, i) * Math.sqrt(24)
  return mid(s, i) * (1 - Math.min(0.2, Math.max(0.02, distance)))
}

const isSharpDrop = (s: Series, i: number) => {
  const move = mid(s, i) / mid(s, i - 1) - 1
  return move <= -0.02 && move <= -3 * hourlyMove(s, i - 1)
}

/** Average of the last 24 funding rates published strictly before the decision. */
function fundingDay(s: Series, i: number) {
  const rates: number[] = []
  for (let k = i - 24; k < i; k++) if (Number.isFinite(s.rate[k])) rates.push(s.rate[k])
  return rates.length >= 23 ? mean(rates) : Number.NaN
}

/** Six significant digits and never less than cents, which suits both $49,800.00 and $0.12968. */
export const plain = (price: number) =>
  `$${price.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: Math.max(2, 5 - Math.floor(Math.log10(price))),
  })}`
/** A percentage for display, with a real minus sign and never a signed zero. */
export function signed(value: number) {
  const text = Math.abs(value).toFixed(1)
  return `${Number(text) === 0 ? '' : value > 0 ? '+' : '−'}${text}%`
}
const isMidnight = (s: Series, i: number) => (s.start + i * hour) % 86400 === 0

export type RuleId = 'breakout' | 'rebound' | 'shorts'
export type Rule = {
  id: RuleId
  version: number
  name: string
  summary: string
  /** Frozen inputs, hashed into the trial identity. */
  settings: Record<string, number | string>
  card: {
    claim: string
    otherSide: string
    recurs: string
    persists: string
    alternative: string
    falsifier: string
    source?: { label: string; url: string }
  }
  enter: (s: Series, i: number) => boolean
  /** The numbers behind an entry, in one sentence. */
  explain: (s: Series, i: number) => string
  /** How close this coin is to an entry now, in a few words. */
  watch: (s: Series, i: number) => string
  /** `held` is the number of hourly checks since the entry decision. */
  exit: (s: Series, i: number, held: number) => string | null
}

export const rules: Rule[] = [
  {
    id: 'breakout',
    version: 1,
    name: 'Breakout',
    summary: 'Buys a coin at a new 7-day high and sells it at a new 3-day low.',
    settings: { highHours: 168, lowHours: 72, check: 'hourly' },
    card: {
      claim: 'Coins that reach a 7-day high keep rising enough to cover costs.',
      otherSide: 'Holders who sell early to lock in a gain, and traders betting on a pullback.',
      recurs: 'News spreads slowly and buyers follow each other. Fresh highs make it visible.',
      persists: 'Most breakouts fail, so the many small losses are hard to sit through.',
      alternative: 'The whole market was rising and any coin would have done as well.',
      falsifier: 'It does no better after costs than holding the same coins.',
      source: {
        label: 'Liu and Tsyvinski, Risks and Returns of Cryptocurrency',
        url: 'https://www.nber.org/papers/w24877',
      },
    },
    enter: (s, i) => beyond(s, i, 168, 1),
    explain: (s, i) =>
      `Price ${plain(mid(s, i))} passed the earlier 7-day high of ${plain(highest(s, i, 168))}.`,
    watch: (s, i) => {
      const gap = (1 - mid(s, i) / highest(s, i, 168)) * 100
      return gap < 0 ? 'At a new 7-day high' : `${gap.toFixed(1)}% below its 7-day high`
    },
    exit: (s, i) => (beyond(s, i, 72, -1) ? '3-day low' : null),
  },
  {
    id: 'rebound',
    version: 1,
    name: 'Dip rebound',
    summary: 'Buys after an unusually sharp one-hour fall and sells four hours later.',
    settings: { dropPct: 2, usualMoves: 3, quietHours: 4, holdHours: 4, check: 'hourly' },
    card: {
      claim: 'A sudden one-hour fall overshoots, and part of it comes back within four hours.',
      otherSide: 'Traders on borrowed money whose positions are being closed for them.',
      recurs: 'Falling prices force sales, and forced sales push prices lower.',
      persists: 'Buying into a crash is uncomfortable, and trading then is expensive.',
      alternative: 'The fall was real news and the price keeps going.',
      falsifier: 'The average rebound is smaller than the cost of trading it.',
    },
    enter: (s, i) => isSharpDrop(s, i) && ![1, 2, 3, 4].some((k) => isSharpDrop(s, i - k)),
    explain: (s, i) =>
      `Fell ${((1 - mid(s, i) / mid(s, i - 1)) * 100).toFixed(1)}% in an hour. Its usual hourly move was ${(hourlyMove(s, i - 1) * 100).toFixed(1)}%.`,
    watch: (s, i) => {
      const move = (mid(s, i) / mid(s, i - 1) - 1) * 100
      const needed = Math.max(2, 300 * hourlyMove(s, i - 1))
      return `Last hour ${signed(move)}. Needs a ${needed.toFixed(1)}% fall`
    },
    exit: (_s, _i, held) => (held >= 4 ? 'Four hours up' : null),
  },
  {
    id: 'shorts',
    version: 1,
    name: 'Crowded shorts',
    summary: 'Buys when short sellers have paid to stay short for a day. Sells when that ends.',
    settings: { averageHours: 24, below: 0, check: 'daily at 00:00 UTC' },
    card: {
      claim: 'When shorts pay to hold their bet, too many people are on that side.',
      otherSide: 'Short sellers willing to pay a fee every hour to stay short.',
      recurs: 'Shorts must buy to get out, so a small rise can force more buying.',
      persists: 'It means owning a coin that most traders expect to fall.',
      alternative: 'The shorts are informed and the coin deserves to fall.',
      falsifier: 'The fee collected and the price change together do not cover costs.',
    },
    enter: (s, i) => isMidnight(s, i) && fundingDay(s, i) < 0,
    explain: (s, i) =>
      `Shorts paid ${(-fundingDay(s, i) * 24 * 100).toFixed(3)}% over the last 24 hours.`,
    watch: (s, i) => {
      const paid = fundingDay(s, i) * 24 * 100
      return `${paid < 0 ? 'Shorts' : 'Buyers'} paid ${Math.abs(paid).toFixed(3)}% over 24 hours`
    },
    exit: (s, i) => (isMidnight(s, i) && fundingDay(s, i) >= 0 ? 'Shorts stopped paying' : null),
  },
]

export const ruleFor = (id: string) => rules.find((r) => r.id === id)

/**
 * Hide everything first available after a decision and ask again. Any change in the answer means
 * the rule was using the future. Returns the number of decisions that changed.
 */
export function leaks(rule: Pick<Rule, 'enter' | 'exit'>, s: Series, checks: number[]) {
  const answer = (view: Series, i: number) =>
    `${rule.enter(view, i)}|${rule.exit(view, i, 1)}|${stopFor(view, i)}`
  return checks.filter((i) => {
    const hidden: Series = { ...s }
    // A shortened view has nothing after its end, so later data cannot be read by mistake.
    for (const key of ['bid', 'ask'] as const) hidden[key] = s[key].subarray(0, i + 1)
    // Funding for the hour starting now is set at this moment, so a decision cannot use it.
    for (const key of ['funding', 'rate', 'fillAt', 'fillBid', 'fillAsk', 'buy', 'sell'] as const)
      hidden[key] = s[key].subarray(0, i)
    return answer(s, i) !== answer(hidden, i)
  }).length
}
