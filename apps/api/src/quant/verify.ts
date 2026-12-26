import type { Trade } from './account.js'
import type { Series } from './history.js'
import { hour } from './plan.js'
import type { Performance, Replay } from './replay.js'

// A second calculation of a finished replay. It shares no arithmetic with the account or the
// performance code, so a mistake in either shows up as a mismatch. It is a check on the software.
// It does not replace a review by someone who did not write the rule.

const secondsPerDay = 86400

type Rates = { taker: number; floor: number; multiple?: number }

function sideCost(quantity: number, price: number, middle: number, c: Rates) {
  const paid = quantity * price * c.taker + quantity * Math.abs(price - middle)
  const charged = Math.max(paid, quantity * price * c.floor) * (c.multiple ?? 1)
  // The spread is already part of the price, so only the rest leaves the account separately.
  return charged - quantity * Math.abs(price - middle)
}

function fundingTo(series: Series, t: Trade | Open, until: number) {
  let paid = 0
  const begin = t.openedAt
  for (let i = Math.floor((begin - series.start) / hour); i < series.funding.length; i++) {
    const opens = series.start + i * hour
    if (opens + hour <= begin) continue
    if (opens >= until) break
    let rate = series.funding[i]
    if (Number.isNaN(rate)) {
      rate = 0
      for (const back of [3, 2, 1])
        if (!Number.isNaN(series.funding[i - back])) rate = series.funding[i - back]
      if (rate < 0) rate = 0
    }
    const overlap = Math.min(until, opens + hour) - Math.max(begin, opens)
    paid += (rate * overlap) / hour
  }
  return -paid * t.quantity
}

type Open = { symbol: string; quantity: number; entry: number; openedAt: number; decidedAt: number }

export function recheck(r: Replay, all: Series[], c: Rates, p: Performance) {
  const find = (symbol: string) => {
    const series = all.find((s) => s.symbol === symbol)
    if (!series) throw new Error(`No history for ${symbol}`)
    return series
  }
  const problems: string[] = []
  const slotOf = (s: Series, at: number) => {
    // Fill times are unique, so the raw quote can be found again without trusting the trade record.
    const near = Math.floor((at - s.start) / hour)
    for (const i of [near, near - 1, near + 1]) if (s.fillAt[i] === at) return i
    return -1
  }
  const entryCost = (o: Open) => {
    const s = find(o.symbol)
    const i = slotOf(s, o.openedAt)
    if (i < 0) {
      problems.push('Entry has no matching quote')
      return 0
    }
    if (Math.abs(s.buy[i] - o.entry) > 1e-9) problems.push('Entry price differs from its quote')
    // The quote was complete five minutes after its bucket began.
    if (o.openedAt - 300 <= o.decidedAt) problems.push('Entry is not after its decision')
    return sideCost(o.quantity, o.entry, (s.fillBid[i] + s.fillAsk[i]) / 2, c)
  }
  const closed = r.trades.map((t) => {
    const s = find(t.symbol)
    const first = entryCost(t)
    const i = slotOf(s, t.closedAt)
    let last: number
    if (i < 0) {
      if (t.reason !== 'Contract ended') problems.push('Exit has no matching quote')
      let k = Math.floor((t.closedAt - s.start) / hour)
      while (k > 0 && !(s.bid[k] > 0)) k--
      last = sideCost(t.quantity, t.exit, (s.bid[k] + s.ask[k]) / 2, c)
    } else {
      if (Math.abs(s.sell[i] - t.exit) > 1e-9) problems.push('Exit price differs from its quote')
      if (t.closedAt - 300 <= t.exitDecidedAt) problems.push('Exit is not after its decision')
      last = sideCost(t.quantity, t.exit, (s.fillBid[i] + s.fillAsk[i]) / 2, c)
    }
    if (t.closedAt <= t.openedAt) problems.push('Exit is not after the entry')
    const net = t.quantity * t.exit - t.quantity * t.entry - first - last
    return { t, s, first, net: net + fundingTo(s, t, t.closedAt) }
  })
  const open = r.open.map((o) => ({ t: o, s: find(o.symbol), first: entryCost(o) }))

  // Rebuild the account value at every midnight from the raw prices and the list of trades.
  const values: number[] = []
  for (let k = 0; k <= Math.round((r.to - r.from) / secondsPerDay); k++) {
    const at = r.from + k * secondsPerDay
    let value = r.daily[0]
    for (const x of closed) if (x.t.closedAt <= at) value += x.net
    for (const x of [...closed.filter((y) => y.t.closedAt > at), ...open]) {
      if (x.t.openedAt > at) continue
      let i = Math.round((at - x.s.start) / hour)
      while (!(x.s.bid[i] > 0) && x.s.start + i * hour > x.t.openedAt) i--
      const seen = x.s.start + i * hour > x.t.openedAt
      const mark = seen ? (x.s.bid[i] + x.s.ask[i]) / 2 : entryMid(x.s, x.t)
      value += x.t.quantity * (mark - x.t.entry) - x.first + fundingTo(x.s, x.t, at)
    }
    values.push(value)
  }
  function entryMid(s: Series, t: Trade | Open) {
    const i = slotOf(s, t.openedAt)
    return (s.fillBid[i] + s.fillAsk[i]) / 2
  }

  let worst = 0
  values.forEach((v, i) => {
    worst = Math.max(worst, Math.abs(v / r.daily[i] - 1) * 100)
  })
  let high = 0
  let fall = 0
  for (const v of values) {
    if (v > high) high = v
    if ((high - v) / high > fall) fall = (high - v) / high
  }
  const steps = values.slice(1).map((v, i) => (v - values[i]) / values[i])
  let total = 0
  let squares = 0
  for (const x of steps) {
    total += x
    squares += x * x
  }
  const variance = (squares - (total * total) / steps.length) / (steps.length - 1)
  const again = {
    netPct: ((values[values.length - 1] - values[0]) / values[0]) * 100,
    maxDrawdownPct: fall * 100,
    sharpe: variance > 0 ? (total / steps.length / Math.sqrt(variance)) * Math.sqrt(365) : null,
    tradeNet: closed.reduce((n, x) => n + x.net, 0),
  }
  const compare = (mine: number | null, theirs: number | null, tolerance: number) => {
    if (mine === null || theirs === null) return mine === theirs ? 0 : 100
    const gap = Math.abs(mine - theirs)
    // Near zero a ratio is meaningless, so a small fixed difference is allowed instead.
    return gap <= tolerance ? 0 : (gap / Math.max(Math.abs(mine), Math.abs(theirs))) * 100
  }
  return {
    problems: [...new Set(problems)],
    mismatchPct: Math.max(
      worst,
      compare(again.netPct, p.netPct, 1e-6),
      compare(again.maxDrawdownPct, p.maxDrawdownPct, 1e-6),
      compare(again.sharpe, p.sharpe, 1e-6),
      compare(again.tradeNet, p.dollars.net, 1e-6),
    ),
  }
}
