import { z } from 'zod'
import {
  apply,
  chargeFor,
  type Event,
  equity,
  execute,
  invested,
  type Order,
  openAccount,
  type Position,
  roundDown,
} from './account.js'
import { fundingFor, indexAt, mid, type Series, timeAt } from './history.js'
import { type Costs, hour, universe } from './plan.js'
import { closeWithdrawn, exitOrder, type Replay } from './replay.js'
import { answers, bar, type Condition, combine, condition, unknown, yes } from './signals.js'

// The flex bot: a reader's own strategy, run over the same prices and costs as the lab's rules.
// The reader picks the size and the exits, so the lab's risk limits do not apply here. Money is
// still counted by the lab's account, and no purchase spends more than that account holds.

/** Saved quotes price a $1,000 order, so a test starts with no more than that. */
export const startMoney = 1000
const day = 86400

const coinNames = universe.map((c) => c.coin) as [string, ...string[]]
const pct = (max: number) => z.number().min(0.1).max(max).nullable()

export const strategy = z
  .strictObject({
    coins: z.array(z.enum(coinNames)).min(1).max(universe.length),
    buy: z.array(condition).min(1).max(4),
    /** True when every buy condition is needed, false when any one is enough. */
    buyAll: z.boolean(),
    /** Any one of these sells, checked as often as the buy conditions. */
    sell: z.array(condition).max(4),
    // These are checked every hour, however rarely the conditions are.
    stopPct: pct(90),
    targetPct: pct(1000),
    trailPct: pct(90),
    maxHours: z.number().int().min(1).max(8760).nullable(),
    /** Share of the account put into each trade. */
    sizePct: z.number().min(5).max(100),
    /** Hours between checks of the conditions. */
    every: bar,
    /** One calendar year, or null for the whole practice period. */
    year: z.number().int().min(2000).max(2100).nullable(),
  })
  .refine((x) => new Set(x.coins).size === x.coins.length)
  .refine((x) => x.sell.length || [x.stopPct, x.targetPct, x.trailPct, x.maxHours].some(Boolean))
  .refine((x) => [...x.buy, ...x.sell].every((c) => c.kind !== 'cross' || c.short < c.long))
export type Strategy = z.infer<typeof strategy>

/** One coin with every answer the strategy needs already worked out. */
export type Ready = {
  s: Series
  lot: number
  /** Last hour with a price. Silence after it means the exchange removed the contract. */
  last: number
  buy: Int8Array
  sell: Int8Array[]
}

/** Answers are kept by coin and condition, because most tests change one number at a time. */
export function prepare(
  x: Strategy,
  market: Series[],
  known = new Map<string, Int8Array>(),
): Ready[] {
  const answer = (c: Condition, s: Series) => {
    const key = `${s.symbol} ${JSON.stringify(c)}`
    const found = known.get(key) ?? answers(c, s, market[0])
    known.set(key, found)
    return found
  }
  return universe.flatMap(({ symbol, coin, lot }, i) => {
    if (!x.coins.includes(coin)) return []
    const s = market[i]
    if (s?.symbol !== symbol) throw new Error('Prices are out of order')
    return {
      s,
      lot,
      last: s.bid.findLastIndex((_, k) => mid(s, k) > 0),
      buy: combine(
        x.buy.map((c) => answer(c, s)),
        x.buyAll,
      ),
      sell: x.sell.map((c) => answer(c, s)),
    }
  })
}

export type Run = Replay & {
  /** Share of the account in each coin once the orders of every hour were filled. */
  weights: Float64Array[]
  /** The account at the start of every hour, and at the end. */
  values: number[]
  /** Cost of the round trips opened in every hour, as a share of the account. */
  charges: Float64Array
  /** Buy signals that led to no trade. */
  skipped: { money: number; small: number; price: number }
}

/**
 * Run a strategy. It buys when the buy rule turns true, not for as long as it stays true, so a
 * stopped trade is not bought straight back. Orders fill from that hour's first new quote.
 * With a delay they fill later but count from the check that decided them, so of that run only the
 * trades and the final value are exact.
 */
export function simulate(
  x: Strategy,
  ready: Ready[],
  from: number,
  to: number,
  c: Costs,
  delayHours = 0,
): Run {
  const clock = ready[0].s
  const first = indexAt(clock, from)
  const end = indexAt(clock, to)
  const a = openAccount(from, startMoney)
  const daily = [a.start]
  const values: number[] = []
  const skipped = { money: 0, small: 0, price: 0 }
  const weights = ready.map(() => new Float64Array(end - first))
  const charges = new Float64Array(end - first)
  /** The last known answer of each coin's buy rule. */
  const before = new Map<string, number>()
  /** Highest bid since each purchase, for the trailing stop. */
  const tops = new Map<string, number>()
  const commit = (e: Event) => apply(a, e)
  const waiting = (symbol: string) => {
    for (const order of a.pending.values()) if (order.symbol === symbol) return true
    return false
  }
  let exposure = 0

  function reasonToSell(p: Position, r: Ready, i: number, at: number) {
    const bid = r.s.bid[i]
    const top = Math.max(tops.get(p.symbol) ?? p.entry, bid)
    tops.set(p.symbol, top)
    if (x.stopPct && bid <= p.entry * (1 - x.stopPct / 100)) return 'stop'
    if (x.trailPct && bid <= top * (1 - x.trailPct / 100)) return 'trail'
    if (x.targetPct && bid >= p.entry * (1 + x.targetPct / 100)) return 'target'
    if (x.maxHours && (at - p.decidedAt) / hour >= x.maxHours) return 'time'
    if ((at / hour) % x.every) return null
    const rule = r.sell.findIndex((answer) => answer[i] === yes)
    return rule < 0 ? null : `rule-${rule}`
  }

  function buy(order: Order, r: Ready, j: number, price: number) {
    const quote = { at: r.s.fillAt[j], bid: r.s.fillBid[j], ask: r.s.fillAsk[j] }
    const middle = (quote.bid + quote.ask) / 2
    const value = equity(a)
    const wanted = (value * x.sizePct) / 100
    const perDollar = chargeFor(1 / price, price, middle, c)
    const free = (value - invested(a)) / (1 + perDollar.fee + perDollar.floor)
    const spend = Math.min(wanted, free)
    // A sliver of leftover cash is not the trade that was asked for.
    const short = spend < wanted / 2
    const quantity = short ? 0 : roundDown(spend / price, r.lot)
    if (!(quantity > 0)) {
      skipped[short ? 'money' : 'small']++
      return commit({ type: 'cancel', at: quote.at, id: order.id, reason: 'Skipped' })
    }
    const { fee, floor, spread } = chargeFor(quantity, price, middle, c)
    // Selling again costs about the same, so both halves are counted here.
    charges[j - first] += (2 * (fee + floor + spread)) / value
    commit({
      type: 'fill',
      at: quote.at,
      id: order.id,
      quantity,
      price,
      mid: middle,
      fee,
      floor,
      funding: 0,
    })
    tops.set(order.symbol, price)
  }

  for (let i = first; i <= end; i++) {
    const at = timeAt(clock, i)
    if (a.positions.size) {
      const marks: Record<string, number> = {}
      const funding: Record<string, number> = {}
      for (const { s } of ready) {
        const p = a.positions.get(s.symbol)
        if (!p) continue
        if (mid(s, i) > 0) marks[s.symbol] = mid(s, i)
        funding[s.symbol] = fundingFor(s, p.quantity, p.fundedTo, at)
      }
      commit({ type: 'check', at, marks, funding })
    }
    if (at % day === 0 && i > first) daily.push(equity(a))
    values.push(equity(a))
    // Funding shrinks the account but not the position, so a full account can read 110% invested.
    exposure += Math.min(1, invested(a) / equity(a))
    if (i === end) break

    for (const r of ready) {
      const { s } = r
      const p = a.positions.get(s.symbol)
      if (p && s.bid[i] > 0 && !waiting(s.symbol)) {
        const reason = reasonToSell(p, r, i, at)
        if (reason) commit({ type: 'order', at, order: exitOrder(p, s.bid[i], at, reason) })
      }
      if (p && i - r.last >= 24) {
        // A sale still waiting for a price can never be filled. The removal replaces it.
        for (const o of a.pending.values())
          if (o.symbol === s.symbol)
            commit({ type: 'cancel', at, id: o.id, reason: 'Contract ended' })
        closeWithdrawn(a, s, r.last, at, c, commit)
      }
    }
    if ((at / hour) % x.every === 0)
      for (const { s, buy: answer } of ready) {
        if (answer[i] === unknown) continue
        const fresh = answer[i] === yes && before.get(s.symbol) !== yes
        before.set(s.symbol, answer[i])
        // A coin being sold at this check can be bought back, but only by a new signal.
        if (!fresh || (a.positions.has(s.symbol) && !waiting(s.symbol))) continue
        const order: Order = {
          id: `${at}-${s.symbol}-buy`,
          symbol: s.symbol,
          side: 'buy',
          // Sized in dollars when it fills, after any sale at the same check has freed its money.
          quantity: 0,
          price: s.ask[i],
          stop: 0,
          risk: 0,
          decidedAt: at,
          reason: 'signal',
        }
        commit({ type: 'order', at, order })
      }

    const j = i + delayHours
    for (const order of [...a.pending.values()]) {
      const r = ready.find((k) => k.s.symbol === order.symbol)
      if (!r) continue
      const price = j < end ? r.s[order.side][j] : Number.NaN
      if (!(price > 0)) {
        // A purchase is given up. A sale keeps trying at every later check.
        if (order.side === 'sell') continue
        skipped.price++
        commit({ type: 'cancel', at, id: order.id, reason: 'Skipped' })
        continue
      }
      if (order.side === 'buy') {
        buy(order, r, j, price)
        continue
      }
      const p = a.positions.get(order.symbol)
      const quote = { at: r.s.fillAt[j], bid: r.s.fillBid[j], ask: r.s.fillAsk[j], price }
      const owed = p ? fundingFor(r.s, p.quantity, p.fundedTo, quote.at) : 0
      commit(execute(order, quote, r.lot, c, owed))
    }
    ready.forEach(({ s }, k) => {
      const p = a.positions.get(s.symbol)
      if (p) weights[k][i - first] = (p.quantity * p.mark) / equity(a)
    })
  }
  return {
    from,
    to,
    daily,
    trades: a.trades,
    open: [...a.positions.values()],
    exposure: exposure / (end - first + 1),
    vetoes: {},
    cancels: {},
    haltedAt: null,
    latchedDays: 0,
    weights,
    values,
    charges,
    skipped,
  }
}
