import { type Costs, costs as defaultCosts, limits as policy, scoring } from './plan.js'

// One paper account, driven only by events. The backtest and the live paper bot both use it, so a
// result measured on history comes from the same code that runs forward. No order leaves this file.

export type Order = {
  id: string
  symbol: string
  side: 'buy' | 'sell'
  quantity: number
  /** Price available when the decision was made. */
  price: number
  stop: number
  /** Dollars planned to be lost at the stop, costs included. Held until the trade closes. */
  risk: number
  decidedAt: number
  reason: string
}
export type Position = {
  id: string
  symbol: string
  quantity: number
  planned: number
  entry: number
  entryMid: number
  stop: number
  risk: number
  decidedAt: number
  openedAt: number
  fundedTo: number
  mark: number
  low: number
  fees: number
  floor: number
  funding: number
  why: string
}
export type Trade = {
  id: string
  symbol: string
  quantity: number
  decidedAt: number
  openedAt: number
  exitDecidedAt: number
  closedAt: number
  planned: number
  entry: number
  exit: number
  stop: number
  /** Dollars planned to be lost at the stop, costs included. */
  risk: number
  /** Dollars. `move` is the change in the mid price and `spread` what crossing the market cost. */
  move: number
  spread: number
  fees: number
  floor: number
  funding: number
  net: number
  netBp: number
  worstBp: number
  why: string
  reason: string
}
export type Halt = 'drawdown' | 'silence' | 'changed'
export type Event =
  | { type: 'check'; at: number; marks: Record<string, number>; funding: Record<string, number> }
  | { type: 'order'; at: number; order: Order }
  | { type: 'veto'; at: number; id: string; symbol: string; reason: string }
  | {
      type: 'fill'
      at: number
      id: string
      quantity: number
      price: number
      mid: number
      fee: number
      floor: number
      funding: number
    }
  | { type: 'cancel'; at: number; id: string; reason: string }
  | { type: 'missed'; at: number; hours: number; reason: string }
  | { type: 'halt'; at: number; reason: Halt }
  | { type: 'resume'; at: number }
  | { type: 'kill'; at: number }
  | { type: 'clear'; at: number }
  | { type: 'end'; at: number; reason: string }
  | { type: 'finish'; at: number }

export type Account = {
  start: number
  startedAt: number
  /** Largest order the operator approved as normal, in dollars. */
  normal: number
  cash: number
  peak: number
  day: number
  dayOpen: number
  checkedAt: number
  checks: number
  missed: number
  latched: boolean
  halted: Halt | null
  killed: boolean
  /** Why the run is closing its positions, then whether it has. */
  ending: string | null
  finished: boolean
  positions: Map<string, Position>
  pending: Map<string, Order>
  /** Every order ID ever answered, so a repeated request cannot reserve twice. */
  decisions: Map<string, string>
  trades: Trade[]
  vetoes: Record<string, number>
  cancels: Record<string, number>
}

const dayOf = (at: number) => Math.floor(at / 86400)

export function openAccount(at: number, start: number = scoring.equity): Account {
  return {
    start,
    startedAt: at,
    normal: Math.min(policy.orderUsd, (start * policy.namePct) / 100),
    cash: start,
    peak: start,
    day: dayOf(at),
    dayOpen: start,
    checkedAt: at,
    checks: 0,
    missed: 0,
    latched: false,
    halted: null,
    killed: false,
    ending: null,
    finished: false,
    positions: new Map(),
    pending: new Map(),
    decisions: new Map(),
    trades: [],
    vetoes: {},
    cancels: {},
  }
}

export function equity(a: Account) {
  let total = a.cash
  for (const p of a.positions.values()) total += p.quantity * (p.mark - p.entry)
  return total
}
export function invested(a: Account) {
  let total = 0
  for (const p of a.positions.values()) total += p.quantity * p.mark
  return total
}
/** Subtracting first keeps a fall of exactly 10% from reading as 9.999% and missing its limit. */
export const drawdownPct = (a: Account) => Math.max(0, ((a.peak - equity(a)) / a.peak) * 100)

/** Fee, spread and slippage for one side. The spread is already inside `price`. */
export function chargeFor(quantity: number, price: number, middle: number, c: Costs) {
  const notional = quantity * price
  const fee = notional * c.taker
  const spread = quantity * Math.abs(price - middle)
  const shortfall = Math.max(0, notional * c.floor - fee - spread)
  return { fee, spread, floor: shortfall + ((c.multiple ?? 1) - 1) * (fee + spread + shortfall) }
}

/** Net result of one long trade in dollars and in basis points of what was paid to enter. */
export function settle(t: {
  quantity: number
  entry: number
  exit: number
  fees: number
  funding: number
}) {
  const net = t.quantity * (t.exit - t.entry) - t.fees + t.funding
  return { net, netBp: (10000 * net) / (t.quantity * t.entry) }
}

export function roundDown(quantity: number, decimals: number) {
  const scale = 10 ** decimals
  // The nudge keeps values such as 0.29 * 100 from losing a whole step to binary rounding.
  return Math.floor(quantity * scale + 1e-9) / scale
}

export function sizeFor(q: {
  budget: number
  price: number
  stop: number
  unitCost: number
  cap: number
  lot: number
}) {
  const distance = q.price - q.stop
  if (!(distance > 0) || !(q.budget > 0) || !(q.cap > 0)) return 0
  return roundDown(Math.min(q.budget / (distance + q.unitCost), q.cap / q.price), q.lot)
}

/** Why new exposure is blocked right now, or null. Exits are never blocked. */
export function blocked(a: Account) {
  if (a.finished || a.ending) return 'Run ended'
  if (a.killed) return 'Emergency stop'
  if (a.halted === 'silence') return 'Halted after a silence'
  if (a.halted === 'changed') return 'Halted because the rules changed'
  if (a.halted) return 'Halted by drawdown'
  if (a.latched) return 'Daily loss limit'
  return null
}

export type Request = {
  id: string
  symbol: string
  at: number
  bid: number
  ask: number
  stop: number
  lot: number
  reason: string
}

/**
 * Check every limit and size the order against what is left after open and pending trades.
 * Returns the order to reserve, or the reason it was refused. Missing inputs always refuse.
 */
export function gate(a: Account, q: Request, limits = policy): Order | string {
  const block = blocked(a)
  if (block) return block
  const entries = [...a.pending.values()].filter((o) => o.side === 'buy')
  if (a.positions.has(q.symbol) || entries.some((o) => o.symbol === q.symbol)) return 'Already held'
  if (!(q.bid > 0 && q.ask > q.bid)) return 'No valid quote'
  if (((q.ask - q.bid) / ((q.ask + q.bid) / 2)) * 10000 > limits.spreadBp) return 'Spread too wide'
  if (!(q.stop > 0 && q.stop < q.bid)) return 'Invalid stop'
  if (!(a.normal > 0)) return 'No size baseline'
  if (a.positions.size + entries.length >= limits.names) return 'No free slot'

  const value = equity(a)
  const fall = drawdownPct(a)
  const share = limits.ladder.reduce((left, [from, keep]) => (fall >= from ? keep : left), 1)
  const reservedRisk = [...a.positions.values(), ...entries].reduce((n, p) => n + p.risk, 0)
  const lostToday = Math.max(0, a.dayOpen - value)
  const budget = Math.min(
    (value * limits.lossPct * share) / 100,
    (a.dayOpen * limits.dailyLossPct) / 100 - lostToday - reservedRisk,
  )
  if (!(budget > 0)) return 'Loss budget used'
  const reservedCash = entries.reduce((n, o) => n + o.quantity * o.price, 0)
  const unitCost = 2 * defaultCosts.floor * q.ask
  const quantity = sizeFor({
    budget,
    price: q.ask,
    stop: q.stop,
    unitCost,
    lot: q.lot,
    cap: Math.min(
      (value * limits.namePct) / 100,
      limits.orderUsd,
      value - invested(a) - reservedCash,
    ),
  })
  if (!(quantity > 0)) return 'Too small to trade'
  if (quantity * q.ask >= limits.sizeMultiple * a.normal) return 'Size check failed'
  return {
    id: q.id,
    symbol: q.symbol,
    side: 'buy',
    quantity,
    price: q.ask,
    stop: q.stop,
    risk: quantity * (q.ask - q.stop + unitCost),
    decidedAt: q.at,
    reason: q.reason,
  }
}

/** One answer per order ID. The first call reserves or refuses, and a retry changes nothing. */
export function submit(a: Account, q: Request, commit: (e: Event) => void, limits = policy) {
  const known = a.decisions.get(q.id)
  if (known) return known
  const answer = gate(a, q, limits)
  if (typeof answer === 'string')
    commit({ type: 'veto', at: q.at, id: q.id, symbol: q.symbol, reason: answer })
  else commit({ type: 'order', at: q.at, order: answer })
  return a.decisions.get(q.id)
}

/** Release every waiting entry. Exits are left alone because they reduce risk. */
export function cancelEntries(a: Account, at: number, reason: string, commit: (e: Event) => void) {
  for (const order of [...a.pending.values()])
    if (order.side === 'buy') commit({ type: 'cancel', at, id: order.id, reason })
}

/** Turn a real quote into a fill, or cancel an entry the market has moved away from. */
export function execute(
  order: Order,
  quote: { at: number; bid: number; ask: number; price: number },
  lot: number,
  c: Costs = defaultCosts,
  funding = 0,
): Event {
  const middle = (quote.bid + quote.ask) / 2
  const cancel = (reason: string): Event => ({
    type: 'cancel',
    at: quote.at,
    id: order.id,
    reason,
  })
  let quantity = order.quantity
  if (order.side === 'buy') {
    if (((quote.ask - quote.bid) / middle) * 10000 > policy.spreadBp)
      return cancel('Spread too wide')
    if (quote.price > order.price * (1 + policy.chasePct / 100)) return cancel('Price moved away')
    if (quote.bid <= order.stop) return cancel('Stop already reached')
    // Never spend more than was reserved.
    quantity = roundDown(
      Math.min(order.quantity, (order.quantity * order.price) / quote.price),
      lot,
    )
    if (!(quantity > 0)) return cancel('Too small to trade')
  }
  const { fee, floor } = chargeFor(quantity, quote.price, middle, c)
  return {
    type: 'fill',
    at: quote.at,
    id: order.id,
    quantity,
    price: quote.price,
    mid: middle,
    fee,
    floor,
    funding,
  }
}

const count = (book: Record<string, number>, key: string) => {
  book[key] = (book[key] ?? 0) + 1
}

export function apply(a: Account, e: Event) {
  if (e.type === 'check') {
    for (const p of a.positions.values()) {
      const paid = e.funding[p.symbol]
      // An unknown payment stays owed and is settled by a later check.
      if (paid !== undefined) {
        p.funding += paid
        a.cash += paid
        p.fundedTo = Math.max(p.fundedTo, e.at)
      }
      const mark = e.marks[p.symbol]
      if (mark > 0) {
        p.mark = mark
        p.low = Math.min(p.low, mark)
      }
    }
    const value = equity(a)
    if (dayOf(e.at) !== a.day) {
      a.day = dayOf(e.at)
      a.dayOpen = value
      a.latched = false
    }
    a.peak = Math.max(a.peak, value)
    if (value <= a.dayOpen * (1 - policy.dailyLossPct / 100)) a.latched = true
    a.checkedAt = e.at
    a.checks += 1
  } else if (e.type === 'order') {
    a.decisions.set(e.order.id, 'Reserved')
    a.pending.set(e.order.id, e.order)
  } else if (e.type === 'veto') {
    a.decisions.set(e.id, e.reason)
    count(a.vetoes, e.reason)
  } else if (e.type === 'cancel') {
    if (a.pending.delete(e.id)) count(a.cancels, e.reason)
  } else if (e.type === 'fill') {
    const order = a.pending.get(e.id)
    if (!order) return
    a.pending.delete(e.id)
    a.cash -= e.fee + e.floor
    if (order.side === 'buy') {
      a.positions.set(order.symbol, {
        id: order.id,
        symbol: order.symbol,
        quantity: e.quantity,
        planned: order.price,
        entry: e.price,
        entryMid: e.mid,
        stop: order.stop,
        risk: order.risk,
        decidedAt: order.decidedAt,
        openedAt: e.at,
        fundedTo: e.at,
        mark: e.mid,
        low: e.mid,
        fees: e.fee,
        floor: e.floor,
        funding: 0,
        why: order.reason,
      })
      return
    }
    const p = a.positions.get(order.symbol)
    if (!p) return
    a.positions.delete(order.symbol)
    a.cash += e.funding + p.quantity * (e.price - p.entry)
    const fees = p.fees + e.fee
    const floor = p.floor + e.floor
    const funding = p.funding + e.funding
    a.trades.push({
      id: p.id,
      symbol: p.symbol,
      quantity: p.quantity,
      decidedAt: p.decidedAt,
      openedAt: p.openedAt,
      exitDecidedAt: order.decidedAt,
      closedAt: e.at,
      planned: p.planned,
      entry: p.entry,
      exit: e.price,
      stop: p.stop,
      risk: p.risk,
      move: p.quantity * (e.mid - p.entryMid),
      spread: p.quantity * (p.entry - p.entryMid + e.mid - e.price),
      fees,
      floor,
      funding,
      ...settle({
        quantity: p.quantity,
        entry: p.entry,
        exit: e.price,
        fees: fees + floor,
        funding,
      }),
      worstBp: (Math.min(p.low, e.mid) / p.entry - 1) * 10000,
      why: p.why,
      reason: order.reason,
    })
  } else if (e.type === 'missed') a.missed += e.hours
  else if (e.type === 'halt') a.halted = e.reason
  else if (e.type === 'resume') {
    // After the operator's review, later falls are measured from here.
    if (a.halted === 'drawdown') a.peak = equity(a)
    a.halted = null
  } else if (e.type === 'kill') a.killed = true
  else if (e.type === 'clear') a.killed = false
  else if (e.type === 'end') a.ending = e.reason
  else a.finished = true
}
