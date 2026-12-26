import {
  type Account,
  apply,
  blocked,
  cancelEntries,
  drawdownPct,
  type Event,
  equity,
  execute,
  invested,
  type Order,
  openAccount,
  type Position,
  submit,
  type Trade,
} from './account.js'
import { fundingFor, indexAt, mid, type Series, timeAt } from './history.js'
import { type Costs, contractFor, hour, limits, scoring } from './plan.js'
import { type Rule, stopFor } from './rules.js'
import { deviation, maxDrawdown, mean, standardError, sum, tStatistic } from './stats.js'

const day = 86400

export const exitOrder = (p: Position, price: number, at: number, reason: string): Order => ({
  id: `${p.id}-exit-${at}`,
  symbol: p.symbol,
  side: 'sell',
  quantity: p.quantity,
  price,
  stop: p.stop,
  risk: 0,
  decidedAt: at,
  reason,
})

/** A contract withdrawn by the exchange is closed at the last bid it ever showed. */
export function closeWithdrawn(
  a: Account,
  s: Series,
  last: number,
  at: number,
  c: Costs,
  commit: (e: Event) => void,
) {
  const p = a.positions.get(s.symbol)
  if (!p || last < 0) return
  const known = [...a.pending.values()].find((o) => o.symbol === s.symbol)
  const order = known ?? exitOrder(p, s.bid[last], at, 'Contract ended')
  if (!known) commit({ type: 'order', at, order })
  commit(execute(order, { at, bid: s.bid[last], ask: s.ask[last], price: s.bid[last] }, 0, c))
}

/** Everything decided at one hourly check, in the order it happens: halts, exits, then entries. */
export function decide(
  a: Account,
  rule: Rule,
  all: Series[],
  i: number,
  at: number,
  commit: (e: Event) => void,
) {
  const stopAt = limits.ladder[limits.ladder.length - 1][0]
  if (!a.halted && drawdownPct(a) >= stopAt) commit({ type: 'halt', at, reason: 'drawdown' })
  if (blocked(a)) cancelEntries(a, at, 'Halted', commit)

  const leaving = new Set(
    [...a.pending.values()].filter((o) => o.side === 'sell').map((o) => o.symbol),
  )
  const held = new Set(a.positions.keys())
  for (const s of all) {
    const p = a.positions.get(s.symbol)
    if (!p || leaving.has(s.symbol) || !(s.bid[i] > 0)) continue
    const hours = Math.round((timeAt(s, i) - p.decidedAt) / hour)
    const reason = s.bid[i] <= p.stop ? 'Stop reached' : rule.exit(s, i, hours)
    if (!reason) continue
    commit({ type: 'order', at, order: exitOrder(p, s.bid[i], timeAt(s, i), reason) })
  }
  for (const s of all) {
    // An overlapping signal is ignored, including on the check that closes the trade.
    if (held.has(s.symbol) || !rule.enter(s, i)) continue
    submit(
      a,
      {
        id: `${rule.id}-${timeAt(s, i)}-${s.symbol}-buy`,
        symbol: s.symbol,
        at: timeAt(s, i),
        bid: s.bid[i],
        ask: s.ask[i],
        stop: stopFor(s, i),
        lot: contractFor(s.symbol)?.lot ?? 0,
        reason: rule.explain(s, i),
      },
      commit,
    )
  }
}

export type Replay = {
  from: number
  to: number
  /** Account value at each UTC midnight, starting value first. */
  daily: number[]
  trades: Trade[]
  /** Positions still open at the end. They count in the account value but not as completed trades. */
  open: Position[]
  /** Average share of the account that was invested. */
  exposure: number
  vetoes: Record<string, number>
  cancels: Record<string, number>
  haltedAt: number | null
  latchedDays: number
}

/** Remember a rule's answers so stress tests do not repeat the lookbacks. */
export function remember(rule: Rule): Rule {
  const known = new WeakMap<Series, Int8Array>()
  return {
    ...rule,
    enter: (s, i) => {
      let answers = known.get(s)
      if (!answers) {
        answers = new Int8Array(s.bid.length).fill(-1)
        known.set(s, answers)
      }
      if (answers[i] < 0) answers[i] = rule.enter(s, i) ? 1 : 0
      return answers[i] === 1
    },
  }
}

/** Run a rule over history. Orders placed at one check fill from that hour's first new quote. */
export function replay(
  rule: Rule,
  all: Series[],
  from: number,
  to: number,
  c: Costs,
  delayHours = 0,
): Replay {
  const start = indexAt(all[0], from)
  const end = indexAt(all[0], to)
  // Silence after this hour means the contract was withdrawn. A gap before it is only an outage,
  // and a position stays open through one because nobody could have traded.
  const ends = new Map(all.map((s) => [s.symbol, s.bid.findLastIndex((_, i) => mid(s, i) > 0)]))
  const a = openAccount(from)
  const daily = [a.start]
  const latched = new Set<number>()
  let exposure = 0
  let haltedAt: number | null = null
  const commit = (e: Event) => {
    if (e.type === 'halt') haltedAt ??= e.at
    apply(a, e)
  }
  for (let i = start; i <= end; i++) {
    const at = timeAt(all[0], i)
    const marks: Record<string, number> = {}
    const funding: Record<string, number> = {}
    for (const s of all) {
      const p = a.positions.get(s.symbol)
      if (!p) continue
      if (mid(s, i) > 0) marks[s.symbol] = mid(s, i)
      funding[s.symbol] = fundingFor(s, p.quantity, p.fundedTo, at)
    }
    commit({ type: 'check', at, marks, funding })
    if (at % day === 0 && i > start) daily.push(equity(a))
    exposure += invested(a) / equity(a)
    if (a.latched) latched.add(a.day)
    if (i === end) break
    decide(a, rule, all, i, at, commit)

    for (const s of all) {
      const last = ends.get(s.symbol) ?? i
      if (i - last >= 24) closeWithdrawn(a, s, last, at, c, commit)
    }

    const j = i + delayHours
    for (const order of [...a.pending.values()]) {
      const s = all.find((x) => x.symbol === order.symbol)
      if (!s) continue
      const price = j < end ? (order.side === 'buy' ? s.buy[j] : s.sell[j]) : Number.NaN
      if (!(price > 0)) {
        // An entry is given up. An exit keeps trying at every later check.
        if (order.side === 'buy') commit({ type: 'cancel', at, id: order.id, reason: 'No quote' })
        continue
      }
      const p = a.positions.get(order.symbol)
      const owed =
        order.side === 'sell' && p ? fundingFor(s, p.quantity, p.fundedTo, s.fillAt[j]) : 0
      const quote = { at: s.fillAt[j], bid: s.fillBid[j], ask: s.fillAsk[j], price }
      commit(execute(order, quote, contractFor(order.symbol)?.lot ?? 0, c, owed))
    }
  }
  return {
    from,
    to,
    daily,
    trades: a.trades,
    open: [...a.positions.values()],
    exposure: exposure / (end - start + 1),
    vetoes: a.vetoes,
    cancels: a.cancels,
    haltedAt,
    latchedDays: latched.size,
  }
}

/** Daily change of an equal mix of every contract that had a price on both days. */
export function basketReturns(all: Series[], from: number, to: number) {
  const returns: number[] = []
  for (let at = from; at < to; at += day) {
    const moves = all.flatMap((s) => {
      const change = mid(s, indexAt(s, at + day)) / mid(s, indexAt(s, at)) - 1
      return Number.isFinite(change) ? [change] : []
    })
    returns.push(moves.length ? mean(moves) : 0)
  }
  return returns
}

export const dailyReturns = (values: number[]) =>
  values.slice(1).map((value, i) => value / values[i] - 1)

export const grow = (returns: number[]) => returns.reduce((value, r) => value * (1 + r), 1)
const annual = (total: number, days: number) => (total ** (365 / days) - 1) * 100
const month = (at: number) => new Date(at * 1000).toISOString().slice(0, 7)

export type Performance = ReturnType<typeof performance>

export function performance(r: Replay, basket: number[]) {
  const returns = dailyReturns(r.daily)
  const days = returns.length
  const total = r.daily[days] / r.daily[0]
  // Same coins, held all the time, with the same average amount invested. No costs charged to it.
  const passive = basket.map((change) => change * r.exposure)
  const excess = returns.map((change, i) => change - passive[i])
  const nets = r.trades.map((t) => t.net)
  const won = sum(nets.filter((n) => n > 0))
  const lost = -sum(nets.filter((n) => n < 0))
  const cost = (key: 'move' | 'spread' | 'fees' | 'floor' | 'funding') =>
    sum(r.trades.map((t) => t[key]))
  const months = new Map<string, number>()
  returns.forEach((change, i) => {
    const key = month(r.from + i * day)
    months.set(key, (months.get(key) ?? 1) * (1 + change))
  })
  const worst = [...months].sort((a, b) => a[1] - b[1])[0]
  const holds = r.trades.map((t) => (t.closedAt - t.openedAt) / hour).sort((a, b) => a - b)
  const volatility = deviation(returns)
  const error = standardError(excess, scoring.lagDays)
  const traded = sum(r.trades.map((t) => t.quantity * (t.entry + t.exit)))
  return {
    days,
    netPct: (total - 1) * 100,
    annualPct: annual(total, days),
    volatilityPct: volatility * Math.sqrt(365) * 100,
    sharpe: volatility > 0 ? (mean(returns) / volatility) * Math.sqrt(365) : null,
    maxDrawdownPct: maxDrawdown(r.daily),
    worstMonth: worst ? { month: worst[0], pct: (worst[1] - 1) * 100 } : null,
    trades: r.trades.length,
    stillOpen: r.open.length,
    winPct: r.trades.length ? (nets.filter((n) => n > 0).length / nets.length) * 100 : null,
    profitFactor: lost > 0 ? won / lost : null,
    averageNetBp: r.trades.length ? mean(r.trades.map((t) => t.netBp)) : null,
    medianHoldHours: holds.length ? holds[Math.floor((holds.length - 1) / 2)] : null,
    exposurePct: r.exposure * 100,
    /** Dollars bought and sold each year for every dollar in the account. */
    turnover: (traded / mean(r.daily)) * (365 / days),
    dollars: {
      move: cost('move'),
      spread: -cost('spread'),
      fees: -cost('fees'),
      floor: -cost('floor'),
      funding: cost('funding'),
      net: sum(nets),
    },
    comparatorPct: (grow(passive) - 1) * 100,
    excessAnnualPct: mean(excess) * 365 * 100,
    /** 95% range for the yearly difference, allowing for neighbouring days moving together. */
    excessRangePct: [-1.96, 1.96].map((z) => (mean(excess) + z * error) * 365 * 100),
    tStat: tStatistic(excess, scoring.lagDays),
    /** Share of all winning dollars that came from the single best trade. */
    biggestWinPct: won > 0 ? (Math.max(...nets) / won) * 100 : null,
    haltedAt: r.haltedAt,
    latchedDays: r.latchedDays,
  }
}
