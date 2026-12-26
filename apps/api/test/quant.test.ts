import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  type Account,
  apply,
  chargeFor,
  type Event,
  equity,
  execute,
  gate,
  openAccount,
  type Request,
  settle,
  sizeFor,
  submit,
} from '../src/quant/account.js'
import { cheater, inventedMarkets, runControls, sampleChecks } from '../src/quant/controls.js'
import {
  emptySeries,
  fundingFor,
  nextQuote,
  type Quote,
  type Series,
  toHourly,
} from '../src/quant/history.js'
import { judge } from '../src/quant/judge.js'
import { costs, hour, limits, plan, universe } from '../src/quant/plan.js'
import { basketReturns, performance, remember, replay } from '../src/quant/replay.js'
import { leaks, type Rule, rules, stopFor } from '../src/quant/rules.js'
import { luckBar, maxDrawdown, normalQuantile, quantile, tStatistic } from '../src/quant/stats.js'
import { blockInterval, classify, clockErrors, findEvents, study } from '../src/quant/study.js'
import { recheck } from '../src/quant/verify.js'

const near = (a: number, b: number, tolerance = 1e-9) =>
  assert.ok(Math.abs(a - b) <= tolerance, `${a} is not within ${tolerance} of ${b}`)
const iso = (at: number) => new Date(at * 1000).toISOString()

test('test window splits 60/20/20 on whole days and the last fifth starts after practice', () => {
  assert.equal(iso(plan.validation), '2025-07-20T00:00:00.000Z')
  assert.equal(iso(plan.exam), '2026-04-06T00:00:00.000Z')
  assert.equal(iso(plan.to), '2026-12-22T00:00:00.000Z')
  near((plan.validation - plan.from) / (plan.to - plan.from), 0.6)
  near((plan.exam - plan.from) / (plan.to - plan.from), 0.8)
})

test('luck bar matches the playbook checks and never drops below three', () => {
  assert.equal(luckBar(1), 3)
  assert.equal(luckBar(4), 3)
  near(luckBar(100), 3, 0.005)
  near(luckBar(1000), 3.26, 0.005)
  near(luckBar(10000), 3.86, 0.005)
  near(normalQuantile(0.975), 1.959964, 1e-6)
  assert.ok(Number.isNaN(luckBar(0)))
})

test('statistics handle interpolation, serial dependence and undefined variance', () => {
  near(quantile([1, 2, 3, 4], 0.9), 3.7)
  near(maxDrawdown([100, 120, 90, 130, 117]), 25)
  assert.ok(Number.isNaN(tStatistic(Array(50).fill(0.01), 5)))
  assert.ok(Number.isNaN(tStatistic([1, 2, 3], 5)))
  // With no lag this is the ordinary t-statistic using the population variance.
  near(tStatistic([1, 2, 3, 4], 0), 2.5 / Math.sqrt(1.25 / 4), 1e-9)
  // Days that repeat each other carry less evidence than independent ones.
  const repeated = Array.from({ length: 400 }, (_, i) => (Math.floor(i / 5) % 2 ? 1.2 : -1))
  assert.ok(tStatistic(repeated, 10) !== tStatistic(repeated, 0))
})

const quote = (at: number, price: number, fresh = true): Quote => ({
  at,
  bid: price - 1,
  ask: price + 1,
  buy: price + 2,
  sell: price - 2,
  fresh,
})

test('hourly view never uses a price from after the decision', () => {
  const t = plan.from
  // Every five-minute bucket is priced by its own start time, so the source is visible.
  const quotes = Array.from({ length: 36 }, (_, k) => quote(t - 3600 + k * 300, 1000 + k))
  const s = toHourly('PF_XBTUSD', quotes, t, 2)
  // Bucket 11 covers 23:55 to 00:00 and is the last one complete at midnight.
  assert.equal(s.bid[0], 1010)
  // The fill skips the bucket that starts at the decision and uses the one after it.
  assert.equal(s.fillAt[0], t + 600)
  assert.equal(s.buy[0], 1000 + 13 + 2)
  assert.equal(s.sell[0], 1000 + 13 - 2)
})

test('repeated, crossed and missing quotes are skipped, then treated as missing', () => {
  const t = plan.from
  const stale = [
    quote(t - 900, 100),
    quote(t - 600, 100, false),
    quote(t - 300, 100, false),
    quote(t + 300, 105, false),
    { ...quote(t + 600, 106), ask: 104 },
    quote(t + 900, 107),
  ]
  const s = toHourly('PF_XBTUSD', stale, t, 1)
  assert.equal(s.bid[0], 99, 'a 15 minute old quote is still allowed')
  assert.equal(s.fillAt[0], t + 1200, 'a repeated or crossed quote cannot fill')
  const old = toHourly('PF_XBTUSD', [quote(t - 1200, 100), quote(t + 1800, 100)], t, 1)
  assert.ok(Number.isNaN(old.bid[0]))
  assert.ok(Number.isNaN(old.buy[0]))
  assert.equal(nextQuote(stale, t, 1800)?.at, t + 900)
  assert.equal(nextQuote(stale, t, 900), undefined, 'the wait limit includes the whole bucket')
})

test('funding is charged by the minute and never assumed to be a gift when missing', () => {
  const s = emptySeries('PF_XBTUSD', 0, 10)
  s.funding.set([1, 2, -4])
  near(fundingFor(s, 2, 1800, 3600), -1)
  near(fundingFor(s, 2, 0, 7200), -6)
  near(fundingFor(s, 1, 7200, 10800), 4)
  assert.equal(fundingFor(s, 1, 10800, 14400) + 0, 0, 'an unknown receipt is not credited')
  s.funding[2] = 4
  near(fundingFor(s, 1, 10800, 14400), -4, 0)
  assert.equal(fundingFor(s, 1, 3600, 3600) + 0, 0)
})

test('specification fixture: $1.79 on $1,000.01 is about 17.90 basis points', () => {
  const result = settle({
    quantity: 0.01,
    entry: 100001,
    exit: 100300,
    fees: 1,
    funding: -0.2,
  })
  near(result.net, 1.79)
  near(result.netBp, 17.9, 0.001)
})

test('an entry before the signal, or an exit before four hours, fails the clock check', () => {
  const at = Date.parse('2024-01-01T10:00:00Z') / 1000
  const fill = (from: number) => ({ from, at: from + 1, bid: 1, ask: 2, price: 1 })
  assert.equal(clockErrors({ at, entry: fill(at - 2), exit: null }).length, 1)
  assert.equal(clockErrors({ at, entry: fill(at + 3), exit: fill(at + 4 * hour) }).length, 1)
  assert.deepEqual(clockErrors({ at, entry: fill(at + 3), exit: fill(at + 4 * hour + 4) }), [])
})

test('costs count the spread once and top up to the ten basis point floor', () => {
  // $1,000 each way at the floor costs $2 in total.
  const cheap = chargeFor(10, 100, 100, costs)
  near(cheap.fee + cheap.spread + cheap.floor, 1)
  const wide = chargeFor(10, 101, 100, costs)
  near(wide.spread, 10)
  assert.equal(wide.floor, 0, 'a real cost above the floor is not charged twice')
  const doubled = chargeFor(10, 100, 100, { ...costs, multiple: 2 })
  near(doubled.fee + doubled.spread + doubled.floor, 2)
})

test('sizing fixtures from the playbook', () => {
  const base = { budget: 50, price: 100, stop: 98, unitCost: 0.2, lot: 0 }
  assert.equal(sizeFor({ ...base, cap: 100000 }), 22)
  assert.equal(sizeFor({ ...base, cap: 1000 }), 10)
  near(sizeFor({ budget: 50, price: 50000, stop: 49500, unitCost: 0, cap: 1e6, lot: 4 }), 0.1)
  assert.equal(sizeFor({ ...base, stop: 101, cap: 1000 }), 0)
  assert.equal(sizeFor({ ...base, budget: 1, cap: 1000 }), 0)
})

const ask = (over: Partial<Request> = {}): Request => ({
  id: 'one',
  symbol: 'PF_ETHUSD',
  at: 3600,
  bid: 99.99,
  ask: 100,
  stop: 95,
  lot: 3,
  reason: 'test',
  ...over,
})
const drive = (a: Account) => {
  const events: Event[] = []
  return {
    events,
    commit: (e: Event) => {
      events.push(e)
      apply(a, e)
    },
  }
}
const check = (at: number, marks: Record<string, number> = {}): Event => ({
  type: 'check',
  at,
  marks,
  funding: {},
})

test('only one of two requests can reserve the last of the loss budget, and a retry is free', () => {
  const a = openAccount(0)
  // $10,000 allows $200 a day. Leave exactly $50 of it.
  a.positions.set('PF_XBTUSD', { ...holding('PF_XBTUSD', 1, 100), risk: 150 })
  const { events, commit } = drive(a)
  const first = submit(a, ask(), commit)
  const second = submit(a, ask({ id: 'two', symbol: 'PF_SOLUSD' }), commit)
  assert.equal(first, 'Reserved')
  const reserved = [...a.pending.values()][0].risk
  assert.ok(reserved > 49.9 && reserved <= 50)
  assert.notEqual(second, 'Reserved')
  assert.equal(a.pending.size, 1)
  const before = events.length
  assert.equal(submit(a, ask({ ask: 1 }), commit), 'Reserved')
  assert.equal(events.length, before, 'a retry records nothing')
})

function holding(symbol: string, quantity: number, price: number) {
  return {
    id: symbol,
    symbol,
    quantity,
    planned: price,
    entry: price,
    entryMid: price,
    stop: price * 0.9,
    risk: 10,
    decidedAt: 0,
    openedAt: 0,
    fundedTo: 0,
    mark: price,
    low: price,
    fees: 0,
    floor: 0,
    funding: 0,
    why: '',
  }
}

test('the risk gate refuses every unsafe or incomplete request', () => {
  const refuse = (reason: string, q: Partial<Request>, prepare?: (a: Account) => void) => {
    const a = openAccount(0)
    prepare?.(a)
    assert.equal(gate(a, ask(q)), reason)
  }
  assert.equal(typeof gate(openAccount(0), ask()), 'object')
  refuse('No valid quote', { bid: Number.NaN })
  refuse('No valid quote', { bid: 100, ask: 100 })
  refuse('Spread too wide', { bid: 99.6 })
  refuse('Invalid stop', { stop: Number.NaN })
  refuse('Invalid stop', { stop: 99.99 })
  refuse('Too small to trade', { lot: 0, bid: 99_990, ask: 100_000, stop: 90_000 })
  refuse('No size baseline', {}, (a) => {
    a.normal = 0
  })
  refuse('Size check failed', {}, (a) => {
    a.normal = 300
  })
  refuse('Emergency stop', {}, (a) => apply(a, { type: 'kill', at: 0 }))
  refuse('Halted after a silence', {}, (a) => apply(a, { type: 'halt', at: 0, reason: 'silence' }))
  refuse('Already held', {}, (a) => a.positions.set('PF_ETHUSD', holding('PF_ETHUSD', 1, 100)))
  refuse('No free slot', {}, (a) => {
    for (const c of universe.filter((x) => x.symbol !== 'PF_ETHUSD').slice(0, limits.names))
      a.positions.set(c.symbol, holding(c.symbol, 1, 100))
  })
})

test('no order is larger than a tenth of the account or the size the quotes can price', () => {
  const small = openAccount(0, 5000)
  const order = gate(small, ask({ stop: 99.5 }))
  assert.ok(typeof order === 'object')
  near(order.quantity * order.price, 500)
  const large = gate(openAccount(0, 100_000), ask({ stop: 99.5 }))
  assert.ok(typeof large === 'object')
  near(large.quantity * large.price, limits.orderUsd)
})

test('drawdown shrinks new trades, then halts until the operator restarts', () => {
  const planned = (fall: number) => {
    const a = openAccount(0)
    a.cash = 10000 * (1 - fall / 100)
    a.dayOpen = a.cash
    const order = gate(a, ask({ stop: 80 }))
    return typeof order === 'object' ? order.risk / a.cash : 0
  }
  near(planned(4.9), 0.005, 1e-5)
  near(planned(5), 0.0025, 1e-5)
  near(planned(10), 0.00125, 1e-5)
  assert.equal(planned(15), 0)
  const a = openAccount(0)
  a.cash = 8400
  apply(a, { type: 'halt', at: 0, reason: 'drawdown' })
  apply(a, check(3 * 86400))
  assert.equal(a.halted, 'drawdown', 'a new day does not clear a halt')
  apply(a, { type: 'resume', at: 3 * 86400 })
  assert.equal(a.halted, null)
  assert.equal(a.peak, 8400)
})

test('a two percent daily loss blocks entries until the next UTC day', () => {
  const a = openAccount(0)
  a.positions.set('PF_XBTUSD', holding('PF_XBTUSD', 10, 100))
  apply(a, check(3600, { PF_XBTUSD: 80 }))
  assert.equal(equity(a), 9800)
  assert.equal(gate(a, ask()), 'Daily loss limit')
  apply(a, check(7200, { PF_XBTUSD: 100 }))
  assert.equal(gate(a, ask()), 'Daily loss limit', 'a recovery does not lift it')
  apply(a, check(86400, { PF_XBTUSD: 100 }))
  assert.equal(typeof gate(a, ask()), 'object')
})

test('a fill spends no more than was reserved and repeats change nothing', () => {
  const a = openAccount(0)
  const { commit } = drive(a)
  submit(a, ask({ stop: 99.5 }), commit)
  const order = [...a.pending.values()][0]
  const fill = execute(order, { at: 4000, bid: 100.4, ask: 100.5, price: 100.6 }, 3)
  assert.ok(fill.type === 'fill')
  assert.ok(fill.quantity < order.quantity)
  assert.ok(fill.quantity * fill.price <= order.quantity * order.price)
  commit(fill)
  const cash = a.cash
  commit(fill)
  assert.equal(a.cash, cash)
  assert.equal(a.positions.size, 1)
  assert.equal(a.pending.size, 0)
})

test('an entry is cancelled when the price runs away, gaps to the stop or the spread widens', () => {
  const a = openAccount(0)
  const { commit } = drive(a)
  submit(a, ask(), commit)
  const order = [...a.pending.values()][0]
  const reason = (bid: number, offer: number, price = offer) => {
    const e = execute(order, { at: 4000, bid, ask: offer, price }, 3)
    return e.type === 'cancel' ? e.reason : e.type
  }
  assert.equal(reason(101.1, 101.2), 'Price moved away')
  assert.equal(reason(94.9, 95), 'Stop already reached')
  assert.equal(reason(99, 100), 'Spread too wide')
  assert.equal(reason(99.99, 100), 'fill')
  const exit = execute(
    { ...order, side: 'sell', quantity: 1 },
    { at: 1, bid: 50, ask: 90, price: 50 },
    3,
  )
  assert.equal(exit.type, 'fill', 'a protective exit is never refused')
})

test('no rule uses the future, and the check catches one that does', () => {
  const [market] = inventedMarkets(3, 60)
  const checks = sampleChecks(market.bid.length, 150)
  for (const rule of rules) assert.equal(leaks(rule, market, checks), 0, rule.id)
  assert.ok(leaks(cheater, market, checks) > 0)
})

const flat = (length: number, price = 100): Series => {
  const s = emptySeries('PF_ETHUSD', plan.from, length)
  for (let i = 0; i < length; i++) {
    // A tiny wobble gives the coin a usual move to compare against.
    const value = price * (1 + (i % 2 ? 0.001 : -0.001))
    s.bid[i] = value * 0.9999
    s.ask[i] = value * 1.0001
    s.fillAt[i] = s.start + i * hour + 600
    s.fillBid[i] = s.bid[i]
    s.fillAsk[i] = s.ask[i]
    s.buy[i] = s.ask[i]
    s.sell[i] = s.bid[i]
    s.funding[i] = 0
    s.rate[i] = 0
  }
  return s
}
const setPrice = (s: Series, i: number, value: number) => {
  s.bid[i] = value * 0.9999
  s.ask[i] = value * 1.0001
}
const rule = (id: string) => rules.find((r) => r.id === id) as Rule

test('breakout needs a new 7-day high and leaves on a new 3-day low', () => {
  const s = flat(400)
  assert.equal(rule('breakout').enter(s, 300), false)
  setPrice(s, 300, 101)
  assert.equal(rule('breakout').enter(s, 300), true)
  assert.equal(rule('breakout').enter(s, 301), false)
  setPrice(s, 320, 99)
  assert.equal(rule('breakout').exit(s, 320, 20), '3-day low')
  assert.equal(rule('breakout').enter(s, 100), false, 'not enough history')
  for (let i = 200; i < 220; i++) s.bid[i] = Number.NaN
  assert.equal(rule('breakout').enter(s, 300), false, 'too many missing hours')
})

test('dip rebound needs a sharp fall and ignores repeats for four hours', () => {
  const s = flat(400)
  setPrice(s, 300, 97)
  setPrice(s, 301, 97)
  assert.equal(rule('rebound').enter(s, 300), true)
  setPrice(s, 302, 94)
  assert.equal(rule('rebound').enter(s, 302), false)
  setPrice(s, 350, 99)
  assert.equal(rule('rebound').enter(s, 350), false, 'a one percent fall is not sharp')
  assert.equal(rule('rebound').exit(s, 303, 3), null)
  assert.equal(rule('rebound').exit(s, 304, 4), 'Four hours up')
  s.bid[340] = Number.NaN
  setPrice(s, 341, 90)
  assert.equal(rule('rebound').enter(s, 341), false, 'a missing hour breaks the pair')
})

test('crowded shorts looks once a day at rates published before the decision', () => {
  const s = flat(400)
  s.rate.fill(-1e-5)
  assert.equal(rule('shorts').enter(s, 240), true)
  assert.equal(rule('shorts').enter(s, 241), false)
  s.rate.fill(1e-5, 0, 240)
  assert.equal(rule('shorts').enter(s, 240), false, 'the rate set at the decision does not count')
  assert.equal(rule('shorts').exit(s, 240, 24), 'Shorts stopped paying')
})

test('stops stay between 2% and 20% and need a full week of prices', () => {
  const s = flat(400)
  near(stopFor(s, 300) / 100, 0.98, 0.002)
  assert.ok(Number.isNaN(stopFor(s, 100)))
})

test('replay fills after the decision, balances to the cent and survives a second calculation', () => {
  const days = 120
  const all = inventedMarkets(11, days)
  const to = plan.from + days * 86400
  for (const each of rules) {
    const result = replay(remember(each), all, plan.from, to, costs)
    const p = performance(result, basketReturns(all, plan.from, to))
    assert.equal(result.daily.length, days + 1)
    assert.ok(result.trades.length > 0, each.id)
    for (const t of result.trades) {
      assert.ok(t.openedAt - 300 > t.decidedAt)
      assert.ok(t.closedAt > t.openedAt)
      near(t.move - t.spread - t.fees - t.floor + t.funding, t.net, 1e-6)
    }
    const again = recheck(result, all, costs, p)
    assert.deepEqual(again.problems, [])
    assert.ok(again.mismatchPct < 1e-6, `${each.id} ${again.mismatchPct}`)
  }
})

test('the second calculation notices an altered trade or an early fill', () => {
  const all = inventedMarkets(11, 60)
  const to = plan.from + 60 * 86400
  const result = replay(rule('rebound'), all, plan.from, to, costs)
  const p = performance(result, basketReturns(all, plan.from, to))
  const first = result.trades[0]
  const changed = { ...result, trades: [{ ...first, exit: first.exit * 1.5 }] }
  assert.ok(recheck(changed, all, costs, p).problems.includes('Exit price differs from its quote'))
  const early = { ...result, trades: [{ ...first, decidedAt: first.openedAt }] }
  assert.ok(recheck(early, all, costs, p).problems.includes('Entry is not after its decision'))
  const dropped = { ...result, trades: result.trades.slice(1) }
  assert.ok(recheck(dropped, all, costs, p).mismatchPct > 0.01)
})

test('a withdrawn contract is closed at its last bid instead of vanishing', () => {
  const days = 40
  const to = plan.from + days * 86400
  const s = flat(days * 24 + 1)
  setPrice(s, 300, 101)
  s.buy[300] = s.ask[300]
  s.fillAsk[300] = s.ask[300]
  s.fillBid[300] = s.bid[300]
  for (const key of ['bid', 'ask', 'fillAt', 'fillBid', 'fillAsk', 'buy', 'sell'] as const)
    s[key].fill(Number.NaN, 310)
  const result = replay(rule('breakout'), [s], plan.from, to, costs)
  assert.equal(result.trades.length, 1)
  assert.equal(result.trades[0].reason, 'Contract ended')
  near(result.trades[0].exit, s.bid[309])
  assert.equal(result.trades[0].closedAt, s.start + 333 * hour)
})

test('an outage keeps a position open, because nobody could have traded', () => {
  const days = 40
  const s = flat(days * 24 + 1)
  setPrice(s, 300, 101)
  s.buy[300] = s.ask[300]
  s.fillAsk[300] = s.ask[300]
  s.fillBid[300] = s.bid[300]
  for (const key of ['bid', 'ask', 'fillAt', 'fillBid', 'fillAsk', 'buy', 'sell'] as const)
    s[key].fill(Number.NaN, 310, 355)
  const result = replay(rule('breakout'), [s], plan.from, plan.from + days * 86400, costs)
  assert.ok(result.trades.every((t) => t.reason !== 'Contract ended'))
  assert.ok(result.trades.length === 0 || result.trades[0].closedAt > s.start + 355 * hour)
})

test('controls: noise never passes, the planted edge is measured, the cheat is caught', () => {
  const c = runControls(3, 300)
  assert.equal(c.noise.passed, 0)
  assert.equal(c.noise.runs, 9)
  assert.ok(Math.abs(c.planted.measuredBp - c.planted.expectedBp) < 25)
  assert.equal(c.planted.found, true)
  assert.ok(c.cheater.caught > 0)
})

test('one failed gate rejects a rule and passing all of them still waits for a reviewer', () => {
  const good = {
    ...performance(
      replay(
        remember(rule('rebound')),
        inventedMarkets(77, 300, 0.03),
        plan.from,
        plan.from + 300 * 86400,
        costs,
      ),
      Array(300).fill(0),
    ),
  }
  const sound = { problems: [], mismatchPct: 0, leaks: 0, checks: 100 }
  assert.equal(judge(good, 1, sound).verdict, 'blocked')
  const verdict = (change: object, integrity = sound) =>
    judge({ ...good, ...change }, 1, integrity).verdict
  assert.equal(verdict({ trades: 99 }), 'rejected')
  assert.equal(verdict({ netPct: 0 }), 'rejected')
  assert.equal(verdict({ excessAnnualPct: -1 }), 'rejected')
  assert.equal(verdict({ tStat: 3 }), 'rejected', 'the score must be strictly above the bar')
  assert.equal(verdict({ tStat: Number.NaN }), 'rejected')
  assert.equal(verdict({ haltedAt: 1 }), 'rejected')
  assert.equal(verdict({}, { ...sound, leaks: 1 }), 'rejected')
  assert.equal(verdict({}, { ...sound, mismatchPct: 1 }), 'rejected')
  assert.equal(verdict({}, { ...sound, checks: 0 }), 'rejected')
})

const t0 = plan.from + 100 * 86400
const studyMarket = () => {
  const length = 130 * 24
  const series = flat(length)
  const rates = Array.from({ length: length + 24 * 100 }, (_, k) => {
    const at = plan.from + (k - 24 * 100) * hour
    return { at, absolute: 0, relative: (k % 10) * 1e-6 }
  })
  const quotes = Array.from({ length: (length * hour) / 300 }, (_, k) =>
    quote(plan.from + k * 300, 100_000),
  )
  return { series, rates, quotes, calendar: new Set(rates.map((r) => r.at)) }
}

test('study: a drop starts four quiet hours that skipped drops do not extend', () => {
  const input = studyMarket()
  const i = (t0 - plan.from) / hour
  const falls = [i, i + 2, i + 5]
  let price = 100
  for (let k = i - 1; k <= i + 10; k++) {
    if (falls.includes(k)) price *= 0.97
    setPrice(input.series, k, price)
  }
  const { events, counts } = findEvents(input, 'development')
  assert.deepEqual(
    events.map((e) => (e.at - t0) / hour),
    [0, 5],
  )
  assert.equal(counts.drops, 2)
  assert.equal(counts.quietDrops, 1)
  assert.equal(counts.quietHours, 8)
})

test('study: exactly two percent qualifies and fills respect the arrival and the hold', () => {
  const input = studyMarket()
  const i = (t0 - plan.from) / hour
  for (let k = i - 1; k < input.series.bid.length; k++) {
    input.series.bid[k] = k < i ? 99 : 97
    input.series.ask[k] = k < i ? 101 : 99
  }
  const { events } = findEvents(input, 'development')
  assert.equal(events.length, 1)
  const [event] = events
  assert.equal(event.excluded, null)
  assert.equal(event.entry?.from, t0 + 300)
  assert.equal(event.exit?.from, t0 + 600 + 4 * hour)
  assert.deepEqual(clockErrors(event), [])
  // Bought at 100,002 and sold at 99,998, less a 5 bp fee on each side.
  near(event.bp?.net ?? 0, (-4 / 100_002) * 10000 - 5 - 5 * (99_998 / 100_002), 1e-9)
  assert.ok((event.flooredBp ?? 0) < (event.bp?.net ?? 0))
})

test('study: funding uses the rate published strictly before the drop and a full 90 days', () => {
  const { rates, calendar } = studyMarket()
  const known = new Map(rates.map((r) => [r.at, r.relative]))
  const published = t0 - hour
  known.set(published, 9e-6)
  known.set(t0, 1)
  const tie = classify(known, calendar, t0)
  assert.equal(tie?.at, published, 'the rate set at the drop itself is ignored')
  assert.equal(tie?.compared, 90 * 24)
  known.set(published, 8.2e-6)
  const answer = classify(known, calendar, t0)
  near(answer?.threshold ?? 0, 8.1e-6, 1e-12)
  known.delete(published - 500 * hour)
  assert.equal(classify(known, calendar, t0), null, 'a gap only in this contract is incomplete')
  const venueGap = new Set(calendar)
  venueGap.delete(published - 500 * hour)
  assert.ok(classify(known, venueGap, t0), 'an hour nobody published is not a gap')
})

test('study: an event may not cross a split, and missing exits are counted', () => {
  const input = studyMarket()
  const end = plan.validation
  const length = (end - plan.from) / hour + 1
  const series = flat(length)
  setPrice(series, length - 3, 95)
  const rates = Array.from({ length: length + 24 * 100 }, (_, k) => ({
    at: plan.from + (k - 24 * 100) * hour,
    absolute: 0,
    relative: (k % 10) * 1e-6,
  }))
  const quotes = Array.from({ length: 24 }, (_, k) => quote(end - 7200 + k * 300, 100_000))
  const late = findEvents(
    { series, rates, quotes, calendar: new Set(rates.map((r) => r.at)) },
    'development',
  )
  assert.equal(late.events.at(-1)?.excluded, 'Crosses a split')
  const i = (t0 - plan.from) / hour
  setPrice(input.series, i, 95)
  input.quotes = input.quotes.filter((q) => q.at < t0 + 3 * hour)
  assert.equal(findEvents(input, 'development').events[0].excluded, 'No exit quote')
})

test('study: resampling keeps empty periods, repeats exactly and reports undefined draws', () => {
  const from = 0
  const to = 140 * 86400
  const events = [1, 20, 40, 60, 80].map((day, i) => ({
    at: day * 86400,
    group: i === 0 ? ('high' as const) : ('other' as const),
    net: i === 0 ? 50 : 10,
    dropPct: 3,
  }))
  const once = blockInterval(events, from, to, 14)
  assert.deepEqual(once, blockInterval(events, from, to, 14))
  assert.equal(once.blocks, 10)
  assert.equal(once.highBlocks, 1)
  // The only high event is missed by about 0.9^10 of the draws.
  near(once.undefinedDraws / study.settings.resamples, 0.35, 0.02)
  near(once.low ?? 0, 40)
})
