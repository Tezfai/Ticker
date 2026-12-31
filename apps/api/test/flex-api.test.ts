import assert from 'node:assert/strict'
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, test } from 'node:test'
import * as phone from '../../mobile/src/flex.js'
import { createApi } from '../src/app.js'
import {
  type Appraisal,
  appraise,
  checksFor,
  reorder,
  timing,
  variations,
  windowFor,
  withoutBest,
} from '../src/quant/appraise.js'
import { inventedMarkets } from '../src/quant/controls.js'
import { prepare, type Run, type Strategy, simulate, strategy } from '../src/quant/flex.js'
import { emptySeries } from '../src/quant/history.js'
import { createQuant } from '../src/quant/index.js'
import type { Kraken } from '../src/quant/kraken.js'
import { costs, hour, plan, universe } from '../src/quant/plan.js'
import { basketReturns, performance } from '../src/quant/replay.js'
import type { Condition } from '../src/quant/signals.js'
import { random } from '../src/quant/stats.js'
import { dataFiles, save, saveFunding, saveHours } from '../src/quant/store.js'
import { recheck } from '../src/quant/verify.js'

const root = mkdtempSync(join(tmpdir(), 'flex-api-'))
after(() => rmSync(root, { recursive: true, force: true }))

const coins = universe.map((c) => c.coin)
const dip: Condition = { kind: 'move', side: 'down', pct: 4, hours: 1 }
const idea = (over: object = {}): Strategy =>
  strategy.parse({
    coins,
    buy: [dip],
    buyAll: true,
    sell: [],
    stopPct: null,
    targetPct: null,
    trailPct: null,
    maxHours: 6,
    sizePct: 10,
    every: 1,
    year: null,
    ...over,
  })

test('a second calculation agrees with random strategies, gaps and a removed coin', () => {
  const days = 100
  const to = plan.from + days * 86400
  const next = random(41)
  const pick = <T>(list: readonly T[]) => list[Math.floor(next() * list.length)]
  let trades = 0
  for (let round = 0; round < 12; round++) {
    const all = inventedMarkets(500 + round, days)
    // An outage for everyone, scattered lost hours, and one coin that leaves for good.
    for (const s of all)
      for (let i = 0; i < s.bid.length; i++) {
        const gone = s.symbol === 'PF_MATICUSD' && i > 1500
        if (!gone && !(i > 900 && i < 908) && next() > 0.01) continue
        for (const key of ['bid', 'ask', 'fillAt', 'fillBid', 'fillAsk', 'buy', 'sell'] as const)
          s[key][i] = Number.NaN
        if (next() < 0.5) s.rate[i] = s.funding[i] = Number.NaN
      }
    const x = idea({
      coins: coins
        .filter(() => next() < 0.6)
        .concat('MATIC')
        .filter((c, i, a) => a.indexOf(c) === i),
      buy: [dip, { kind: 'rsi', side: pick(['above', 'below']), value: 50, bar: pick([1, 4]) }],
      buyAll: next() < 0.5,
      sell: next() < 0.5 ? [{ kind: 'extreme', side: 'low', days: 2 }] : [],
      stopPct: pick([null, 2, 6]),
      targetPct: pick([null, 3, 9]),
      trailPct: pick([null, 4]),
      maxHours: pick([5, 50, 700]),
      sizePct: pick([5, 25, 50, 100]),
      every: pick([1, 4, 24]),
    })
    const r = simulate(x, prepare(x, all), plan.from, to, costs)
    const used = all.filter((s) =>
      x.coins.includes(universe.find((c) => c.symbol === s.symbol)?.coin ?? ''),
    )
    const proof = recheck(r, used, costs, performance(r, basketReturns(used, plan.from, to)))
    assert.deepEqual(proof.problems, [], JSON.stringify(x))
    assert.ok(proof.mismatchPct < 1e-6, `${proof.mismatchPct}% apart`)
    trades += r.trades.length
  }
  assert.ok(trades > 500, String(trades))
})

test('random timing finds a planted edge and is rarely fooled without one', async () => {
  const days = 200
  const to = plan.from + days * 86400
  const beat = async (seed: number, planted = 0) => {
    const all = inventedMarkets(seed, days, planted)
    const x = idea()
    const ready = prepare(x, all)
    const luck = await timing(simulate(x, ready, plan.from, to, costs), ready, 1, undefined, 200)
    return luck?.beat ?? Number.NaN
  }
  assert.ok((await beat(77, 0.02)) > 0.99)
  const seeds = Array.from({ length: 24 }, (_, i) => 900 + i)
  const scores = await Promise.all(seeds.map((seed) => beat(seed)))
  // One in twenty passes by luck, so 24 markets should give about one and hardly ever five.
  assert.ok(scores.filter((b) => b >= 0.95).length < 5, scores.join())
  const middle = scores.reduce((a, b) => a + b, 0) / scores.length
  assert.ok(middle > 0.3 && middle < 0.7, String(middle))
})

test('a trend follower can pass, because hindsight versions are left out', async () => {
  // Swings of 20 to 60 days. A version a few days early would own the turn that starts each trade.
  const next = random(5)
  const [blank, ...others] = inventedMarkets(1, 1)
  const hours = 1040 * 24
  const s = emptySeries(blank.symbol, plan.from, hours + 1)
  let [price, way, left] = [100, 1, 0]
  for (let i = 0; i <= hours; i++) {
    if (left-- <= 0) [way, left] = [-way, 24 * (20 + 40 * next())]
    price *= 1 + way * 0.0006 + 0.004 * (next() - 0.5)
    s.bid[i] = s.ask[i] = s.fillBid[i] = s.fillAsk[i] = s.buy[i] = s.sell[i] = price
    s.fillAt[i] = s.start + i * hour + 600
    s.rate[i] = s.funding[i] = 0
  }
  const market = [s, ...others.map((o) => emptySeries(o.symbol, plan.from, hours + 1))]
  const trend = (side: string) => [{ kind: 'average', side, days: 10, pct: 0 }]
  const x = idea({
    coins: ['BTC'],
    sizePct: 100,
    every: 24,
    buy: trend('above'),
    sell: trend('below'),
  })
  const r = await appraise(x, market)
  assert.ok(r.result.netPct > r.hold.netPct)
  assert.ok((r.luck?.beat ?? 0) >= 0.95, String(r.luck?.beat))
})

test('the model behind random timing reproduces the account it is compared with', async () => {
  const all = inventedMarkets(31, 200)
  const x = idea({ sizePct: 25, maxHours: 48 })
  const ready = prepare(x, all)
  const r = simulate(x, ready, plan.from, plan.from + 200 * 86400, costs)
  const luck = await timing(r, ready, 1, undefined, 50)
  const net = ((r.daily.at(-1) ?? 0) / r.daily[0] - 1) * 100
  assert.ok(Math.abs((luck?.own ?? 0) - net) < 2, `${luck?.own} against ${net}`)
  assert.equal(
    luck?.counts.reduce((a, b) => a + b, 0),
    50,
  )
})

test('nearby settings move exactly one number, and stay within what can be typed', () => {
  const x = idea({
    buy: [
      { kind: 'move', side: 'down', pct: 0.1, hours: 1 },
      { kind: 'cross', side: 'above', short: 199, long: 200 },
      { kind: 'funding', side: 'shorts', pct: 0.01 },
      { kind: 'average', side: 'above', days: 50, pct: 0 },
    ],
    sell: [{ kind: 'rsi', side: 'above', value: 97, bar: 4 }],
    stopPct: 5,
  })
  const numbers = (value: unknown): number[] =>
    typeof value === 'number'
      ? [value]
      : value && typeof value === 'object'
        ? Object.values(value).flatMap(numbers)
        : []
  const list = variations(x)
  for (const v of list) {
    assert.ok(strategy.safeParse(v.strategy).success, JSON.stringify(v.change))
    const [before, now] = [numbers(x), numbers(v.strategy)]
    assert.equal(now.filter((n, i) => n !== before[i]).length, 1, JSON.stringify(v.change))
  }
  const found = (field: string, index = 0) =>
    list.flatMap(({ change: c }) => (c.field === field && c.index === index ? [c.value] : []))
  assert.deepEqual(found('hours'), [2])
  assert.deepEqual(found('pct'), [0.125])
  assert.deepEqual(found('pct', 2), [0.008, 0.0125])
  assert.deepEqual(found('days', 3), [40, 63])
  assert.deepEqual(found('short', 1), [159])
  assert.deepEqual(found('value'), [92])
  assert.deepEqual(found('stopPct'), [4, 6.25])
  assert.deepEqual(found('maxHours'), [5, 8])
})

test('every setting the phone offers is one this API accepts, and it can read the answer', async () => {
  const good = (x: unknown) => strategy.safeParse(x).success
  const start = idea()
  let tried = 0
  for (const kind of Object.keys(phone.kinds) as phone.Kind[])
    for (const part of ['buy', 'sell'] as const) {
      const rule = phone.startFor(kind, part)
      assert.ok(good({ ...start, [part]: [rule] }), JSON.stringify(rule))
      for (const control of phone.kinds[kind].controls)
        for (const value of 'steps' in control
          ? control.steps
          : control.options.map((o) => o.key)) {
          const changed = phone.change(rule, control.field, value)
          assert.ok(good({ ...start, [part]: [changed] }), JSON.stringify(changed))
          tried++
        }
    }
  assert.ok(tried > 250, String(tried))
  for (const key of phone.exitOrder)
    for (const value of phone.exits[key].steps) assert.ok(good({ ...start, [key]: value }), key)
  for (const sizePct of phone.sizes) assert.ok(good({ ...start, sizePct }))
  for (const t of phone.templates(coins)) assert.ok(good(t.idea), t.name)

  const r = await appraise(idea({ sizePct: 25, stopPct: 5 }), inventedMarkets(12, 1040))
  const answer = JSON.parse(JSON.stringify({ ...r, checks: checksFor(r, 2) }))
  const read = phone.parseAppraisal(answer)
  assert.equal(read.checks.length, 8)
  assert.equal(read.trades.length, r.trades.length)
  assert.deepEqual(read.order, r.order)
  assert.ok(read.order && read.order.roughPct >= read.order.typicalPct)
  for (const n of read.nearby)
    assert.doesNotMatch(phone.nearbyText(idea({ stopPct: 5 }) as phone.Idea, n), /undefined|NaN/)
})

test('a period stays inside the practice prices', () => {
  assert.deepEqual(windowFor(null), [plan.from, plan.exam])
  assert.deepEqual(windowFor(2023), [plan.from, Date.UTC(2024, 0) / 1000])
  assert.deepEqual(windowFor(2024), [Date.UTC(2024, 0) / 1000, Date.UTC(2025, 0) / 1000])
  assert.deepEqual(windowFor(2026), [Date.UTC(2026, 0) / 1000, plan.exam])
  assert.throws(() => windowFor(2027), /no practice prices for 2027/)
})

test('a full appraisal adds up and says when a strategy never traded', async () => {
  const all = inventedMarkets(8, 1040)
  const r = await appraise(idea({ sizePct: 25 }), all)
  assert.equal(r.days, 1040)
  assert.deepEqual([r.curve[0], r.curve.at(-1)?.[0]], [[plan.from, 1000, 1000], plan.exam])
  const last = r.curve.at(-1) ?? [0, 0, 0]
  assert.ok(Math.abs((last[1] / 1000 - 1) * 100 - r.result.netPct) < 0.01)
  assert.ok(Math.abs((last[2] / 1000 - 1) * 100 - r.hold.netPct) < 0.01)
  const compound = (list: { netPct: number }[]) =>
    (list.reduce((n, x) => n * (1 + x.netPct / 100), 1) - 1) * 100
  for (const parts of [r.halves, r.years])
    assert.ok(Math.abs(compound(parts) - r.result.netPct) < 1e-6)
  assert.deepEqual(
    r.years.map((y) => y.year),
    [2023, 2024, 2025, 2026],
  )
  const count = r.coins.reduce((n, c) => n + c.trades, 0)
  assert.equal(count, r.result.trades)
  assert.equal(r.trades.length, Math.min(400, count))
  assert.ok(r.withoutBest && r.withoutBest.netPct < r.result.netPct)
  assert.ok(r.trades[0].closedAt >= r.trades[1].closedAt)
  assert.deepEqual(
    r.nearby.map((n) => n.field),
    ['pct', 'pct', 'hours', 'maxHours', 'maxHours'],
  )

  const never = await appraise(idea({ buy: [{ ...dip, pct: 90 }] }), all)
  assert.equal(never.result.netPct, 0)
  assert.deepEqual(never.truth, { buy: [0], sell: [], all: 0 })
  assert.deepEqual([never.nearby, never.luck, checksFor(never, 1)], [[], null, []])

  const gone = all.map((s, i) => (i === 5 ? { ...s, bid: s.bid.map(() => Number.NaN) } : s))
  await assert.rejects(appraise(idea({ coins: ['MATIC'] }), gone), /had removed these coins/)
})

test('taking out the best trade also shrinks everything that was built on it', () => {
  const at = (days: number) => plan.from + days * 86400 + 3600
  const trades = [
    { symbol: 'PF_XBTUSD', openedAt: at(0), net: 100 },
    { symbol: 'PF_SOLUSD', openedAt: at(1), net: 1100 },
    { symbol: 'PF_XBTUSD', openedAt: at(2), net: -220 },
  ]
  // SOL doubled the account, so without it the final 1,980 would have been 990.
  const run = { from: plan.from, daily: [1000, 1100, 2200, 1980], trades, open: [] }
  const rest = withoutBest(run as unknown as Run)
  assert.deepEqual([rest?.coin, rest?.openedAt], ['SOL', at(1)])
  assert.ok(Math.abs((rest?.netPct ?? 0) + 1) < 1e-9)
  // A position still open counts too: 142 from the price, less 2 in charges and 8 in funding.
  const held = { symbol: 'PF_XRPUSD', openedAt: at(1), quantity: 2, entry: 100, mark: 171 }
  const open = [{ ...held, fees: 1, floor: 1, funding: -8 }]
  const other = { ...run, daily: [1000, 1100, 1232], trades: trades.slice(0, 1), open }
  const left = withoutBest(other as unknown as Run)
  assert.equal(left?.coin, 'XRP')
  assert.ok(Math.abs((left?.netPct ?? 0) - 10) < 1e-9)
  // Nothing helped, so nothing can be taken out.
  const lost = { ...run, daily: [1000, 900], trades: [{ ...trades[0], net: -100 }] }
  assert.ok(Math.abs((withoutBest(lost as unknown as Run)?.netPct ?? 0) + 10) < 1e-9)
  assert.equal(withoutBest({ ...run, trades: [] } as unknown as Run), null)
})

test('shuffled weeks keep the result and only change the worst fall', () => {
  // Ten good weeks and then ten bad ones: hardly any other order falls as far in one go.
  const path = (weeks: number[]) => {
    const daily = [1000]
    for (const by of weeks) for (let d = 0; d < 7; d++) daily.push(daily[daily.length - 1] * by)
    return daily
  }
  const [up, down] = [1.01, 0.99]
  const grouped = reorder(path([...Array(10).fill(up), ...Array(10).fill(down)]))
  const fall = (1 - down ** 70) * 100
  assert.equal(grouped?.versions, 1000)
  assert.ok((grouped?.worse ?? 9) === 0)
  assert.ok(grouped && grouped.typicalPct < grouped.roughPct && grouped.roughPct < fall)
  // No order can fall less than one bad week, and taking turns is the gentlest one there is.
  const gentle = reorder(path(Array.from({ length: 20 }, (_, i) => (i % 2 ? down : up))))
  assert.ok(gentle && gentle.typicalPct >= (1 - down ** 7) * 100 && gentle.worse > 950)
  // The same weeks give nearly the same answer, whichever order they came in.
  assert.ok(grouped && gentle && Math.abs(grouped.typicalPct - gentle.typicalPct) < 2)
  assert.deepEqual(reorder(path([up, down])), null)
  assert.equal(reorder(Array(400).fill(1000)), null)
  // Identical weeks have only one order, so nothing is worse and every number agrees.
  const same = reorder(path(Array(12).fill(down)))
  assert.equal(same?.worse, 0)
  assert.ok(same && Math.abs(same.typicalPct - (1 - down ** 84) * 100) < 1e-9)
  assert.ok(same && Math.abs(same.roughPct - same.typicalPct) < 1e-9)
})

test('the checks use the numbers they show, and the bar for luck rises with every idea', () => {
  const half = { from: 0, to: 0, netPct: 5, holdPct: 1, trades: 60 }
  const r = {
    result: { netPct: 10, matchedPct: 9, investedPct: 40, trades: 120, stillOpen: 0 },
    halves: [half, half],
    stress: { doubled: 4, later: 6 },
    nearby: [1, 2, 3, -1].map((netPct) => ({ netPct })),
    luck: { beat: 0.96 },
    withoutBest: { coin: 'SOL', openedAt: 0, netPct: 2 },
  } as unknown as Appraisal
  const failed = (x: Appraisal, ideas: number) =>
    checksFor(x, ideas).flatMap((c) => (c.passed ? [] : [c.label]))
  assert.equal(checksFor(r, 1).length, 8)
  assert.deepEqual(failed(r, 1), [])
  assert.deepEqual(failed(r, 2), ['Better than random timing'])
  const luck = checksFor(r, 2)[6]
  assert.equal(luck.need, 'Beats 97.5 in 100, after 2 ideas')
  assert.equal(luck.doubt, 'The same trades on random dates did as well 4 times in 100.')
  const weak = {
    ...r,
    result: { ...r.result, netPct: 8, trades: 1 },
    halves: [half, { ...half, netPct: -1 }],
    stress: { doubled: -2, later: 1 },
    nearby: [1, 2, -3, -1].map((netPct) => ({ netPct })),
    withoutBest: { coin: 'SOL', openedAt: 0, netPct: -4 },
  } as unknown as Appraisal
  assert.deepEqual(failed(weak, 1), [
    'Beat holding the same amount',
    'Works without its best trade',
    'Made money in both halves',
    'Survives doubled costs',
    'Works with nearby settings',
    'Enough trades to judge',
  ])
  const doubts = checksFor(weak, 1).map((c) => c.doubt)
  assert.match(doubts[2], /^One SOL trade made all of the profit\. .* would be −4\.0%\.$/)
  assert.match(doubts[3], /second half/)
  assert.match(doubts[7], /finished 1 trade\./)
})

/** Ten coins with real file formats. Every file is the same, so only one has to be written. */
function savePrices() {
  const folder = mkdtempSync(join(root, 'prices-'))
  const [s] = inventedMarkets(19, (plan.exam - plan.firstQuote) / 86400)
  const shift = plan.firstQuote - s.start
  saveHours(folder, { ...s, start: plan.firstQuote, fillAt: s.fillAt.map((at) => at + shift) })
  const rates = Array.from({ length: s.rate.length - 1 }, (_, i) => ({
    at: plan.firstQuote + i * hour,
    absolute: s.funding[i],
    relative: s.rate[i],
  }))
  saveFunding(folder, s.symbol, rates)
  const files = dataFiles(folder)
  for (const { symbol } of universe.slice(1)) {
    mkdirSync(dirname(files.hours(symbol)), { recursive: true })
    copyFileSync(files.hours(s.symbol), files.hours(symbol))
    copyFileSync(files.funding(s.symbol), files.funding(symbol))
  }
  const contracts = universe.map(({ symbol }) => ({
    symbol,
    lastAt: symbol === 'PF_MATICUSD' ? plan.from + 86400 : plan.exam - 300,
  }))
  save(files.manifest, JSON.stringify({ savedAt: 'today', contracts }))
  return folder
}

const quiet = { quotes: async () => [], recentRates: async () => [] } as unknown as Kraken
const said: string[] = []
const quant = createQuant({ folder: savePrices(), kraken: quiet, say: (line) => said.push(line) })

test('the flex bot answers over HTTP, only nearby and only for a valid strategy', async () => {
  const none = undefined
  const serve = (service?: typeof quant) =>
    createApi(none, none, none, none, none, none, none, none, service)
  assert.equal((await serve().inject('/v1/quant/flex')).statusCode, 404)
  const empty = serve(createQuant({ folder: join(root, 'nothing'), kraken: quiet }))
  assert.deepEqual((await empty.inject('/v1/quant/flex')).json(), { ready: false, ai: false })
  const post = (api: typeof empty, payload: object, remoteAddress = '192.168.1.20') =>
    api.inject({ method: 'POST', url: '/v1/quant/flex', payload, remoteAddress })
  const x = idea({ coins: ['BTC'], sizePct: 100, year: 2026 })
  const early = await post(empty, { strategy: x, ideas: 1 })
  assert.equal(early.statusCode, 409)
  assert.equal(early.json().message, 'No past prices have been downloaded yet.')

  const api = serve(quant)
  const info = await api.inject('/v1/quant/flex')
  assert.equal(info.headers['cache-control'], 'private, no-store')
  assert.equal(info.json().to, plan.exam)
  assert.deepEqual(
    info
      .json()
      .coins.flatMap((c: { coin: string; until: number | null }) => (c.until ? [c.coin] : [])),
    ['MATIC'],
  )
  assert.equal((await post(api, { strategy: x, ideas: 1 }, '203.0.113.9')).statusCode, 404)
  for (const bad of [
    {},
    { strategy: x },
    { strategy: x, ideas: 0 },
    { strategy: { ...x, buy: [] }, ideas: 1 },
  ])
    assert.equal((await post(api, bad)).statusCode, 400, JSON.stringify(bad))
  const answer = await post(api, { strategy: x, ideas: 3 })
  assert.equal(answer.statusCode, 200)
  const body = answer.json()
  assert.equal(body.to, plan.exam)
  assert.equal(body.days, 95)
  assert.equal(body.checks.length, 8)
  assert.match(body.checks[6].need, /after 3 ideas/)
  const missing = await post(api, { strategy: { ...x, year: 2020 }, ideas: 1 })
  assert.equal(missing.statusCode, 409)
  assert.match(missing.json().message, /no practice prices for 2020/)
})

test('tests run one at a time, repeat for free, and refuse to pile up', async () => {
  const { flex } = quant
  const x = (maxHours: number) => idea({ coins: ['BTC'], maxHours, year: 2026 })
  const [first, again] = await Promise.all([flex.test(x(3), 1), flex.test(x(3), 5)])
  assert.equal(first.result, again.result)
  assert.match(again.checks[6].need, /after 5 ideas/)
  const many = await Promise.allSettled([4, 5, 6, 7, 8].map((h) => flex.test(x(h), 1)))
  assert.deepEqual(
    many.map((r) => r.status),
    ['fulfilled', 'fulfilled', 'fulfilled', 'rejected', 'rejected'],
  )
  assert.equal((await flex.test(x(9), 1)).days, 95)
  assert.deepEqual(said, [])
})
