import assert from 'node:assert/strict'
import { test } from 'node:test'
import { prepare, type Strategy, simulate, startMoney, strategy } from '../src/quant/flex.js'
import { emptySeries, type Series } from '../src/quant/history.js'
import { costs, hour, plan, universe } from '../src/quant/plan.js'
import { answers, type Condition, combine, no, unknown, yes } from '../src/quant/signals.js'
import { random } from '../src/quant/stats.js'

const day = 24
const near = (a: number, b: number, tolerance = 1e-9) =>
  assert.ok(Math.abs(a - b) <= tolerance, `${a} is not within ${tolerance} of ${b}`)

type Path = (i: number) => number

/** One coin whose quotes have no spread, so every cost in a test comes from the fee and floor. */
function coin(symbol: string, hours: number, price: Path): Series {
  const s = emptySeries(symbol, plan.from, hours + 1)
  for (let i = 0; i <= hours; i++) {
    const p = price(i)
    if (!(p > 0)) continue
    s.bid[i] = s.ask[i] = s.fillBid[i] = s.fillAsk[i] = s.buy[i] = s.sell[i] = p
    s.fillAt[i] = s.start + i * hour + 600
    s.rate[i] = s.funding[i] = 0
  }
  return s
}

/** All ten coins in order. The ones a test does not mention have no prices at all. */
const market = (hours: number, paths: Record<string, Path>) =>
  universe.map(({ symbol, coin: name }) => coin(symbol, hours, paths[name] ?? (() => Number.NaN)))

const idea = (over: object): Strategy =>
  strategy.parse({
    coins: ['BTC'],
    buy: [{ kind: 'move', side: 'down', pct: 5, hours: 24 }],
    buyAll: true,
    sell: [],
    stopPct: null,
    targetPct: null,
    trailPct: null,
    maxHours: 8760,
    sizePct: 100,
    every: 1,
    year: null,
    ...over,
  })

const run = (x: Strategy, all: Series[], hours: number, c = costs, delay = 0) =>
  simulate(x, prepare(x, all), plan.from, plan.from + hours * hour, c, delay)

/** Hours after the start at which a condition was true. */
function when(c: Condition, price: Path, hours: number) {
  const s = coin('PF_XBTUSD', hours, price)
  return [...answers(c, s, s)].flatMap((a, i) => (a === yes ? [i] : []))
}

test('price rules answer at the right hour and never on a tie', () => {
  // Down exactly 5% from hour 30 on. A day later the fall is no longer inside the window.
  const drop: Path = (i) => (i < 30 ? 100 : 95)
  const fell = when({ kind: 'move', side: 'down', pct: 5, hours: 24 }, drop, 80)
  assert.deepEqual([fell[0], fell.at(-1), fell.length], [30, 53, 24])
  assert.deepEqual(when({ kind: 'move', side: 'down', pct: 5.1, hours: 24 }, drop, 80), [])
  assert.deepEqual(when({ kind: 'move', side: 'up', pct: 5, hours: 24 }, drop, 80), [])

  // A flat price equals its old high and its average, which is neither above nor below.
  const step: Path = (i) => (i < 60 ? 100 : 101)
  const high = when({ kind: 'extreme', side: 'high', days: 2 }, step, 80)
  assert.deepEqual(high, [60])
  assert.deepEqual(when({ kind: 'extreme', side: 'low', days: 2 }, step, 80), [])
  const above = when({ kind: 'average', side: 'above', days: 2, pct: 0 }, step, 120)
  assert.deepEqual([above[0], above.length], [60, 47])
  // The 48-hour average is 100.02 at hour 60, so the price is 0.98% above it.
  assert.equal(when({ kind: 'average', side: 'above', days: 2, pct: 0.97 }, step, 120)[0], 60)
  assert.deepEqual(when({ kind: 'average', side: 'above', days: 2, pct: 0.99 }, step, 120), [])
  const cross = when({ kind: 'cross', side: 'above', short: 1, long: 2 }, step, 120)
  assert.deepEqual([cross[0], cross.length], [60, 47])
})

test('daily rules read the price at midnight UTC and keep that answer all day', () => {
  // Closes at the end of each day: up, up, up, down.
  const closes = [100, 101, 102, 103, 99, 98]
  const path: Path = (i) => closes[Math.floor(i / day)]
  const up = when({ kind: 'streak', side: 'up', days: 3 }, path, 140)
  assert.deepEqual([up[0], up.at(-1), up.length], [72, 95, 24])
  const down = when({ kind: 'streak', side: 'down', days: 2 }, path, 140)
  assert.deepEqual([down[0], down.at(-1)], [120, 140])
  // 1 June 2023 was a Thursday.
  const friday = when({ kind: 'weekday', day: 5 }, path, 140)
  assert.deepEqual([friday[0], friday.at(-1), friday.length], [24, 47, 24])
})

test('RSI matches the published 14-period example', () => {
  const closes = [
    44.3389, 44.0902, 44.1497, 43.6124, 44.3278, 44.8264, 45.0955, 45.4245, 45.8433, 46.0826,
    45.8931, 46.0328, 45.614, 46.282, 46.282, 46.0028, 46.0328, 46.4116, 46.2222, 45.6439, 46.2122,
    46.2521, 45.7137, 46.4515, 45.7835, 45.3548, 44.0288, 44.1783, 44.2181, 44.5672, 43.4205,
    42.6628, 43.1314,
  ]
  const expected = [70.53, 66.32, 66.55, 69.41, 66.36, 57.97, 62.93, 63.26, 56.06, 62.38, 54.71]
  const s = coin('PF_XBTUSD', closes.length - 1, (i) => closes[i])
  const over = (value: number) => answers({ kind: 'rsi', side: 'above', value, bar: 1 }, s, s)
  assert.equal(over(1)[13], unknown)
  expected.forEach((value, k) => {
    assert.equal(over(value - 0.08)[14 + k], yes, `${value} at ${k}`)
    assert.equal(over(value + 0.08)[14 + k], no, `${value} at ${k}`)
  })
})

/** A plain, slow version of each rolling rule, written separately from the fast one. */
function slowly(c: Condition, s: Series, i: number): number {
  const p = (k: number) => (s.bid[k] + s.ask[k]) / 2
  const back = (n: number, to = i) => Array.from({ length: n }, (_, k) => p(to - k))
  const mean = (list: number[]) => list.reduce((a, b) => a + b, 0) / list.length
  if (c.kind === 'extreme') {
    const before = back(c.days * day, i - 1)
    return c.side === 'high' ? p(i) - Math.max(...before) : Math.min(...before) - p(i)
  }
  if (c.kind === 'band') {
    const list = back(c.days * day)
    const spread = Math.sqrt(mean(list.map((x) => (x - mean(list)) ** 2)))
    return c.side === 'above' ? p(i) - mean(list) - 2 * spread : mean(list) - 2 * spread - p(i)
  }
  if (c.kind === 'cross') {
    const gap = mean(back(c.short * day)) - mean(back(c.long * day))
    return c.side === 'above' ? gap : -gap
  }
  if (c.kind === 'macd') {
    const bars: number[] = []
    for (let k = 0; k <= i; k++) if ((s.start / hour + k) % c.bar === 0) bars.push(p(k))
    const smooth = (list: number[], n: number) => {
      let value = mean(list.slice(0, n))
      return list.slice(n - 1).map((x, k) => {
        if (k) value += ((x - value) * 2) / (n + 1)
        return value
      })
    }
    const slow = smooth(bars, 26)
    const fast = smooth(bars, 12).slice(-slow.length)
    const line = fast.map((x, k) => x - slow[k])
    const gap = line[line.length - 1] - (smooth(line, 9).at(-1) ?? 0)
    return c.side === 'above' ? gap : -gap
  }
  throw new Error(c.kind)
}

function wander(seed: number, hours: number): Series {
  const next = random(seed)
  let price = 30000
  const s = coin('PF_XBTUSD', hours, () => {
    price *= Math.exp(0.01 * (next() + next() + next() - 1.5))
    return price
  })
  let rate = 0
  s.rate.forEach((_, i) => {
    rate = 0.95 * rate + 4e-6 * (next() - 0.5)
    s.rate[i] = rate
  })
  return s
}

test('the fast rolling rules agree with slow ones written separately', () => {
  const s = wander(11, 40 * day)
  const list: Condition[] = [
    { kind: 'extreme', side: 'high', days: 7 },
    { kind: 'extreme', side: 'low', days: 3 },
    { kind: 'band', side: 'above', days: 10 },
    { kind: 'band', side: 'below', days: 5 },
    { kind: 'cross', side: 'above', short: 3, long: 12 },
    { kind: 'macd', side: 'above', bar: 1 },
    { kind: 'macd', side: 'below', bar: 4 },
    { kind: 'macd', side: 'above', bar: 24 },
  ]
  for (const c of list) {
    const quick = answers(c, s, s)
    let seen = 0
    // MACD keeps its answer between bars, so it is compared where a bar ends.
    for (let i = 36 * day; i <= 40 * day; i += c.kind === 'macd' ? c.bar : 1) {
      assert.equal(quick[i], slowly(c, s, i) > 0 ? yes : no, `${JSON.stringify(c)} at ${i}`)
      seen++
    }
    assert.ok(seen >= 5)
    assert.ok(quick.includes(yes) && quick.includes(no), `${c.kind} should change`)
  }
})

const everyKind: Condition[] = [
  { kind: 'move', side: 'down', pct: 2, hours: 24 },
  { kind: 'extreme', side: 'high', days: 5 },
  { kind: 'average', side: 'above', days: 10, pct: 1 },
  { kind: 'cross', side: 'above', short: 3, long: 10 },
  { kind: 'rsi', side: 'below', value: 45, bar: 4 },
  { kind: 'band', side: 'below', days: 5 },
  { kind: 'macd', side: 'above', bar: 4 },
  { kind: 'streak', side: 'up', days: 2 },
  { kind: 'pace', side: 'wild' },
  { kind: 'funding', side: 'shorts', pct: 0.001 },
  { kind: 'bitcoin', side: 'above', days: 5 },
  { kind: 'weekday', day: 1 },
]

test('no rule changes its answer when everything after that hour is hidden', () => {
  assert.equal(new Set(everyKind.map((c) => c.kind)).size, 12)
  const hours = 120 * day
  const [s, bitcoin] = [wander(3, hours), wander(4, hours)]
  const hide = (full: Series, i: number) => {
    const cut = emptySeries(full.symbol, full.start, full.bid.length)
    for (const key of ['bid', 'ask'] as const) cut[key].set(full[key].subarray(0, i + 1))
    // The funding rate for the hour that starts now is not public yet.
    cut.rate.set(full.rate.subarray(0, i))
    return cut
  }
  const next = random(9)
  const checks = Array.from({ length: 12 }, () => Math.floor((95 + 24 * next()) * day))
  for (const c of everyKind) {
    const full = answers(c, s, bitcoin)
    assert.ok(full.includes(yes) && full.includes(no), `${c.kind} should change`)
    for (const i of checks)
      assert.equal(answers(c, hide(s, i), hide(bitcoin, i))[i], full[i], `${c.kind} at ${i}`)
  }
  // The same check does catch a rule that reads one hour ahead.
  const ahead = (x: Series, i: number) => (x.bid[i + 1] > x.bid[i] ? yes : no)
  assert.ok(checks.some((i) => ahead(s, i) !== ahead(hide(s, i), i)))
})

test('missing prices leave an answer unknown instead of guessed', () => {
  const flat: Path = (i) => (i >= 40 && i < 50 ? Number.NaN : 100 + i / 1000)
  const s = coin('PF_XBTUSD', 200, flat)
  const at = (c: Condition) => answers(c, s, s)
  // No price, no answer. Three quiet hours are bridged, a longer gap is not.
  const move = at({ kind: 'move', side: 'up', pct: 0.1, hours: 24 })
  assert.equal(move[45], unknown)
  assert.equal(move[63], no)
  assert.equal(move[66], no)
  assert.equal(move[67], unknown)
  assert.equal(move[73], unknown)
  assert.equal(move[74], no)
  // Ten missing hours are too many for a two-day average, and few enough for a ten-day one.
  assert.equal(at({ kind: 'average', side: 'above', days: 2, pct: 0 })[60], unknown)
  assert.equal(at({ kind: 'average', side: 'above', days: 2, pct: 0 })[120], yes)
  assert.equal(at({ kind: 'average', side: 'above', days: 9, pct: 0 })[200], unknown)
  assert.equal(at({ kind: 'extreme', side: 'high', days: 2 })[47], unknown)
})

test('rules combine without inventing an answer', () => {
  const [a, b] = [
    [yes, yes, yes, no, no, unknown],
    [yes, no, unknown, no, unknown, unknown],
  ].map((x) => Int8Array.from(x))
  assert.deepEqual([...combine([a, b], true)], [yes, no, unknown, no, no, unknown])
  assert.deepEqual([...combine([a, b], false)], [yes, yes, yes, no, unknown, unknown])
})

test('it buys once when the rule turns true, then waits for a new signal', () => {
  const path: Path = (i) => (i < 30 ? 100 : i < 40 ? 90 : i < 100 ? 95 : 80)
  const x = idea({ targetPct: 5 })
  const r = run(x, market(200, { BTC: path }), 200)
  assert.equal(r.trades.length, 1)
  const [t] = r.trades
  assert.equal(t.decidedAt, plan.from + 30 * hour)
  assert.equal(t.openedAt, plan.from + 30 * hour + 600)
  assert.equal(t.exitDecidedAt, plan.from + 40 * hour)
  assert.deepEqual([t.entry, t.exit, t.reason], [90, 95, 'target'])
  // Each side pays 0.10% of its value: a 0.05% fee and the rest of the assumed minimum.
  near(t.quantity, startMoney / 1.001 / 90, 1e-4)
  near(t.net, t.quantity * (5 - 0.001 * 185), 1e-9)
  // The rule was still true after the sale at hour 40, so only the fall at hour 100 buys again.
  assert.equal(r.open.length, 1)
  assert.equal(r.open[0].decidedAt, plan.from + 100 * hour)
  near(r.daily.at(-1) ?? 0, startMoney + t.net - r.open[0].quantity * 80 * 0.001, 1e-6)
})

test('each way out closes the trade at the first hour it applies', () => {
  const rise: Path = (i) =>
    i < 30 ? 100 : i < 40 ? 94 : 94 + Math.min(20, i - 40) - Math.max(0, i - 60)
  const cases: [object, string, number][] = [
    [{ targetPct: 10 }, 'target', 50],
    [{ trailPct: 5 }, 'trail', 66],
    [{ stopPct: 5 }, 'stop', 85],
    [{ maxHours: 12 }, 'time', 42],
    [{ sell: [{ kind: 'move', side: 'up', pct: 5, hours: 5 }] }, 'rule-0', 45],
    [
      {
        sell: [
          { kind: 'move', side: 'down', pct: 50, hours: 5 },
          { kind: 'move', side: 'up', pct: 5, hours: 5 },
        ],
      },
      'rule-1',
      45,
    ],
    // Rules wait for the next check. A stop does not.
    [{ every: 4, sell: [{ kind: 'move', side: 'up', pct: 5, hours: 5 }] }, 'rule-0', 48],
    [{ every: 4, stopPct: 5 }, 'stop', 85],
  ]
  for (const [over, reason, at] of cases) {
    const x = idea({ maxHours: null, ...over })
    const [t] = run(x, market(100, { BTC: rise }), 100).trades
    assert.equal(t?.reason, reason, JSON.stringify(over))
    assert.equal((t.exitDecidedAt - plan.from) / hour, at, reason)
  }
})

test('it never spends more than the account holds', () => {
  const drop: Path = (i) => (i < 30 ? 100 : 90)
  const paths = { BTC: drop, ETH: drop, LTC: drop, SOL: drop }
  const coins = Object.keys(paths)
  const r = run(idea({ coins, sizePct: 35, maxHours: 10 }), market(60, paths), 60)
  // Two trades of 35%, then a smaller one with what is left. Nothing remains for a fourth.
  assert.deepEqual(
    r.trades.map((t) => t.symbol),
    ['PF_XBTUSD', 'PF_ETHUSD', 'PF_LTCUSD'],
  )
  assert.deepEqual(r.skipped, { money: 1, small: 0, price: 0 })
  const spent = r.trades.reduce((n, t) => n + t.quantity * t.entry * 1.001, 0)
  assert.ok(spent <= startMoney && spent > 0.99 * startMoney, String(spent))
  // Too little left for even half of the usual amount is left alone.
  const third = run(idea({ coins, sizePct: 45 }), market(60, paths), 60)
  assert.equal(third.open.length, 2)
  assert.equal(third.skipped.money, 2)
  // Six dollars cannot buy the smallest lot of a coin this expensive.
  const dear: Path = (i) => (i < 30 ? 1e8 : 9e7)
  const tiny = run(idea({ sizePct: 5 }), market(60, { BTC: dear }), 60)
  assert.deepEqual(tiny.skipped, { money: 0, small: 1, price: 0 })
})

test('funding is paid from the account, and all of the money is never more than all of it', () => {
  const hours = 130
  const all = market(hours, { BTC: (i) => (i < 30 ? 100 : 95) })
  // Holders pay a tenth of a percent every hour after the purchase at hour 30.
  for (let i = 31; i <= hours; i++) all[0].funding[i] = 0.095
  const r = run(idea({}), all, hours)
  const [p] = r.open
  assert.ok(p.funding < -90 && p.funding > -101, String(p.funding))
  assert.ok(Math.max(...r.weights[0]) > 1.05)
  // It held everything it had for the last 100 of 131 checks.
  near(r.exposure, 100 / 131, 0.002)
})

test('a missed quote loses a purchase, and a sale waits for the next one', () => {
  const drop: Path = (i) => (i < 30 ? 100 : i < 40 ? 90 : 99)
  const all = market(80, { BTC: drop, ETH: drop })
  for (const key of ['fillAt', 'fillBid', 'fillAsk', 'buy', 'sell'] as const) {
    all[0][key][30] = Number.NaN
    for (const i of [40, 41]) all[1][key][i] = Number.NaN
  }
  const r = run(idea({ coins: ['BTC', 'ETH'], sizePct: 50, targetPct: 5 }), all, 80)
  assert.equal(r.skipped.price, 1)
  assert.equal(r.trades.length, 1)
  const [t] = r.trades
  assert.equal(t.symbol, 'PF_ETHUSD')
  assert.equal(t.exitDecidedAt, plan.from + 40 * hour)
  assert.equal(t.closedAt, plan.from + 42 * hour + 600)
})

test('a coin Kraken removed is closed at the last price it showed', () => {
  const gone: Path = (i) => (i < 30 ? 100 : i < 50 ? 90 : i === 50 ? 84 : Number.NaN)
  const holdsOn = run(idea({}), market(120, { BTC: gone }), 120)
  assert.deepEqual(
    holdsOn.trades.map((t) => [t.reason, t.exit, (t.closedAt - plan.from) / hour]),
    [['Contract ended', 84, 74]],
  )
  // The stop is reached in the last hour, when nobody could sell any more.
  const all = market(120, { BTC: gone })
  all[0].sell[50] = Number.NaN
  const stopped = run(idea({ stopPct: 5 }), all, 120)
  assert.deepEqual(
    stopped.trades.map((t) => t.reason),
    ['Contract ended'],
  )
  assert.equal(stopped.open.length, 0)
})

test('higher costs and a slower hand change the result in the expected direction', () => {
  const path: Path = (i) => (i < 30 ? 100 : i < 40 ? 90 + (i - 30) / 10 : 99)
  const all = market(80, { BTC: path })
  const x = idea({ targetPct: 8 })
  const [plain, doubled, late] = [
    run(x, all, 80),
    run(x, all, 80, { ...costs, multiple: 2 } as typeof costs),
    run(x, all, 80, costs, 1),
  ].map((r) => r.trades[0])
  assert.equal(plain.entry, 90)
  assert.equal(late.entry, 90.1)
  const paid = (t: typeof plain) =>
    (t.fees + t.floor + t.spread) / (t.quantity * (t.entry + t.exit))
  near(paid(plain), 0.001, 1e-9)
  near(paid(doubled), 0.002, 1e-9)
})

test('a strategy that could not be run is turned away', () => {
  const good = idea({})
  const bad: object[] = [
    { coins: [] },
    { coins: ['BTC', 'BTC'] },
    { coins: ['DOGE'] },
    { buy: [] },
    { buy: Array(5).fill(good.buy[0]) },
    { maxHours: null },
    { maxHours: 1.5 },
    { sizePct: 101 },
    { sizePct: 4 },
    { stopPct: 0 },
    { every: 2 },
    { leverage: 3 },
    { buy: [{ kind: 'cross', side: 'above', short: 50, long: 50 }] },
    { buy: [{ kind: 'move', side: 'down', pct: 5, hours: 0 }] },
    { buy: [{ kind: 'move', side: 'sideways', pct: 5, hours: 4 }] },
    { buy: [{ kind: 'rsi', side: 'below', value: 30, bar: 3 }] },
    { buy: [{ kind: 'code', text: 'process.exit()' }] },
    { sell: [{ kind: 'extreme', side: 'high', days: 500 }] },
  ]
  assert.equal(strategy.safeParse(good).success, true)
  for (const over of bad)
    assert.equal(strategy.safeParse({ ...good, ...over }).success, false, JSON.stringify(over))
})
