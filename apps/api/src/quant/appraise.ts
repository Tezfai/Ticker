import { settle } from './account.js'
import { Refused } from './bot.js'
import type { Manifest } from './collect.js'
import {
  prepare,
  type Ready,
  type Run,
  type Strategy,
  simulate,
  startMoney,
  strategy,
} from './flex.js'
import { indexAt, mid, type Series } from './history.js'
import { contractFor, costs, hour, plan, scoring, universe } from './plan.js'
import { basketReturns, performance } from './replay.js'
import { signed } from './rules.js'
import { lookback, unknown, yes } from './signals.js'
import { maxDrawdown, mean, quantile, random, sum } from './stats.js'
import { dataFiles, loadCoin, readJson } from './store.js'
import { recheck } from './verify.js'

// What a flex bot run is worth. A profit alone says little, so every test also answers: did
// holding do better, does it survive higher costs and small changes, and could it be luck?

const day = 86400
const listed = 400
const cents = (n: number) => Math.round(n * 100) / 100
/** Six significant digits, enough for any coin's price. */
const short = (n: number) => Number(n.toPrecision(6))
const change = (from: number, to: number) => (to / from - 1) * 100

/** First and last second of the test: one calendar year, or everything outside the sealed part. */
export function windowFor(year: number | null): [number, number] {
  if (year === null) return [plan.from, plan.exam]
  const [start, next] = [year, year + 1].map((y) => Date.UTC(y, 0, 1) / 1000)
  const [from, to] = [Math.max(plan.from, start), Math.min(plan.exam, next)]
  if (to - from < 30 * day) throw new Refused(`There are no practice prices for ${year}.`)
  return [from, to]
}

/** The same coins bought in equal parts with the whole account on day one, then left alone. */
export function holding(ready: Ready[], from: number, to: number) {
  const days = (to - from) / day
  const lines = ready.flatMap(({ s }) => {
    const first = indexAt(s, from)
    let last = Array.from({ length: 24 }, (_, k) => mid(s, first + k)).find((p) => p > 0)
    if (!last) return []
    const start = last
    return [
      Array.from({ length: days + 1 }, (_, d) => {
        const now = mid(s, first + d * 24)
        // A coin the exchange removed keeps its last price, as money left over from it would.
        if (now > 0) last = now
        return (last ?? start) / start
      }),
    ]
  })
  if (!lines.length) return []
  return Array.from({ length: days + 1 }, (_, d) => startMoney * mean(lines.map((x) => x[d])))
}

/** Hourly change of one coin after funding, over the part of the test in which it traded. */
function changes({ s, last: final }: Ready, first: number, end: number) {
  let start = first
  while (start < end && !(mid(s, start) > 0)) start++
  // Orders fill about ten minutes into the hour, so each step runs from one fill to the next.
  const priceAt = (i: number) => {
    const fill = i < end ? (s.fillBid[i] + s.fillAsk[i]) / 2 : Number.NaN
    return fill > 0 ? fill : mid(s, i)
  }
  let last = priceAt(start)
  const steps = Float64Array.from({ length: Math.max(0, Math.min(end, final) - start) }, (_, k) => {
    const now = priceAt(start + k + 1)
    const move = (now > 0 ? now / last - 1 : 0) - (s.rate[start + k] || 0)
    if (now > 0) last = now
    return move
  })
  return { offset: start - first, steps }
}

export type Luck = {
  versions: number
  /** Share of the random versions that did worse than the strategy. */
  beat: number
  /** The strategy itself, worked out the same way as the random versions. */
  own: number
  typical: number
  low: number
  high: number
  /** Counts of random versions in equal steps from `low` to `high`. */
  counts: number[]
}

/**
 * Move the whole pattern of trades to random dates and count how many of those versions did worse.
 * Every version holds the same coins, in the same amounts, for just as long, so it asks whether the
 * timing helped, apart from what the coins did. Each coin's history is treated as a loop.
 *
 * A version that lands a little earlier would own the very move that set off the strategy's own
 * trades. That is hindsight, not chance, so dates within `memory` hours before are left out.
 * Without this, invented prices showed that a trend follower could never pass.
 */
export async function timing(
  run: Run,
  ready: Ready[],
  memory: number,
  breathe: () => Promise<void> = async () => {},
  versions = 1000,
): Promise<Luck | null> {
  const clock = ready[0].s
  const [first, end] = [run.from, run.to].map((at) => indexAt(clock, at))
  const coins = ready.flatMap((r, k) => {
    const { offset, steps } = changes(r, first, end)
    // Stretches of hours in which this coin was held.
    const held: [number, number][] = []
    const weights = run.weights[k].subarray(offset, offset + steps.length)
    weights.forEach((w, i) => {
      if (!w) return
      if (held.at(-1)?.[1] === i) held[held.length - 1][1] = i + 1
      else held.push([i, i + 1])
    })
    return held.length ? [{ offset, steps, weights, held }] : []
  })
  if (!coins.length) return null
  const longest = Math.max(
    ...run.trades.map((t) => t.exitDecidedAt - t.decidedAt),
    ...run.open.map((o) => run.to - o.decidedAt),
  )
  const reach = memory + longest / hour
  const hindsight = (shift: number) =>
    coins.some(({ steps: { length } }) => length - (shift % length) < Math.min(reach, length / 2))

  const hourly = new Float64Array(end - first)
  const result = (shift: number) => {
    hourly.set(run.charges)
    for (const { offset, steps, weights, held } of coins)
      for (const [from, to] of held) {
        let at = (from + shift) % steps.length
        for (let i = from; i < to; i++) {
          hourly[offset + i] -= weights[i] * steps[at]
          if (++at === steps.length) at = 0
        }
      }
    let value = 1
    for (const lost of hourly) value *= Math.max(1e-6, 1 - lost)
    return (value - 1) * 100
  }
  const own = result(0)
  const next = random(20230601)
  const others: number[] = []
  while (others.length < versions) {
    const shift = 1 + Math.floor(next() * (end - first - 1))
    if (hindsight(shift)) continue
    others.push(result(shift))
    if (others.length % 50 === 0) await breathe()
  }
  // A strategy that is always in the market ties with every version, which is no evidence.
  const worse = sum(others.map((x) => (Math.abs(x - own) < 1e-9 ? 0.5 : x < own ? 1 : 0)))
  const low = Math.min(own, quantile(others, 0.01))
  const high = Math.max(own, quantile(others, 0.99))
  const counts = Array(24).fill(0) as number[]
  for (const x of others) {
    const place = Math.floor(((x - low) / (high - low || 1)) * counts.length)
    counts[Math.min(counts.length - 1, Math.max(0, place))]++
  }
  return {
    versions,
    beat: worse / versions,
    own,
    typical: quantile(others, 0.5),
    low,
    high,
    counts,
  }
}

/**
 * The same weeks in random orders. The end result stays the same, because gains multiply in any
 * order, but the worst fall on the way does not. Whole weeks move together, so days that belong to
 * one trade mostly stay side by side. Bad spells longer than a week are broken up, which is why the
 * app calls this a guide and not a limit.
 */
export function reorder(daily: readonly number[], versions = 1000) {
  const weeks: number[][] = []
  for (let i = 1; i < daily.length; i++) {
    if ((i - 1) % 7 === 0) weeks.push([])
    weeks[weeks.length - 1].push(daily[i] / daily[i - 1])
  }
  // With only a few weeks of trading, every order looks much the same.
  if (weeks.filter((w) => w.some((x) => x !== 1)).length < 10) return null
  const own = maxDrawdown(daily)
  const next = random(20230602)
  const falls = Array.from({ length: versions }, () => {
    for (let i = weeks.length - 1; i > 0; i--) {
      const j = Math.floor(next() * (i + 1))
      ;[weeks[i], weeks[j]] = [weeks[j], weeks[i]]
    }
    let value = 1
    return maxDrawdown([
      1,
      ...weeks.flat().map((x) => {
        value *= x
        return value
      }),
    ])
  })
  return {
    versions,
    /** Orders that fell further than the strategy did. */
    worse: falls.filter((x) => x > own + 1e-9).length,
    typicalPct: quantile(falls, 0.5),
    /** One order in twenty fell further than this. */
    roughPct: quantile(falls, 0.95),
  }
}

export type Change = {
  part: 'buy' | 'sell' | 'exit'
  /** Position in the buy or sell list. Exits have none, so theirs is zero. */
  index: number
  field: string
  value: number
}

const exits = ['stopPct', 'targetPct', 'trailPct', 'maxHours'] as const
const numbers = ['pct', 'hours', 'days', 'short', 'long', 'value'] as const

/** Values next to one setting: about a fifth lower and a quarter higher, or five RSI points. */
function around(field: string, value: number) {
  if (field === 'value') return [value - 5, value + 5].filter((n) => n >= 1 && n <= 99)
  if (/pct$/i.test(field))
    return value ? [0.8, 1.25].map((by) => Number((value * by).toPrecision(3))) : []
  return [
    Math.min(value - 1, Math.round(value * 0.8)),
    Math.max(value + 1, Math.round(value * 1.25)),
  ].filter((n) => n >= 1)
}

/** Every version of a strategy with exactly one number moved a little. */
export function variations(x: Strategy): { change: Change; strategy: Strategy }[] {
  const rules = (['buy', 'sell'] as const).flatMap((part) =>
    x[part].flatMap((c, index) =>
      numbers.flatMap((field) => {
        if (!(field in c)) return []
        return around(field, (c as Record<string, unknown>)[field] as number).flatMap((value) => {
          const moved = { ...c, [field]: value } as typeof c
          if (moved.kind === 'cross' && moved.short >= moved.long) return []
          const list = x[part].map((old, i) => (i === index ? moved : old))
          return [{ change: { part, index, field, value }, strategy: { ...x, [part]: list } }]
        })
      }),
    ),
  )
  const outs = exits.flatMap((field) =>
    around(field, x[field] ?? 0).flatMap((value) =>
      x[field] === null
        ? []
        : [
            {
              change: { part: 'exit' as const, index: 0, field, value },
              strategy: { ...x, [field]: value },
            },
          ],
    ),
  )
  return [...rules, ...outs].filter((v) => strategy.safeParse(v.strategy).success)
}

/**
 * The result without the trade that helped most, open ones included. Later trades were sized from an
 * account this one had grown, so its gain is divided out of the final value, not subtracted.
 */
export function withoutBest(run: Run) {
  const valueAt = (at: number) => run.daily[Math.floor((at - run.from) / day)]
  const open = run.open.map((p) => ({
    ...p,
    net: settle({ ...p, exit: p.mark, fees: p.fees + p.floor }).net,
  }))
  const [best] = [...run.trades, ...open]
    .map(({ symbol, openedAt, net }) => ({ symbol, openedAt, grew: net / valueAt(openedAt) }))
    .sort((a, b) => b.grew - a.grew)
  if (!best) return null
  const { symbol, openedAt, grew } = best
  const end = run.daily[run.daily.length - 1] / (1 + Math.max(0, grew))
  return {
    coin: contractFor(symbol)?.coin ?? symbol,
    openedAt,
    netPct: change(run.daily[0], end),
  }
}

/** How often an answer was true, among the checks where it was known. */
function share(list: Int8Array[], first: number, end: number, start: number, every: number) {
  let known = 0
  let true_ = 0
  for (let i = first; i < end; i++) {
    if ((start + i) % every) continue
    for (const a of list) {
      if (a[i] === unknown) continue
      known++
      if (a[i] === yes) true_++
    }
  }
  return known ? (true_ / known) * 100 : null
}

export type Appraisal = Awaited<ReturnType<typeof appraise>>

/** Run one strategy and every check on it. `breathe` lets the server answer others in between. */
export async function appraise(
  x: Strategy,
  market: Series[],
  breathe: () => Promise<void> = async () => {},
) {
  const [from, to] = windowFor(x.year)
  const known = new Map<string, Int8Array>()
  const ready = prepare(x, market, known)
  const held = holding(ready, from, to)
  if (!held.length)
    throw new Refused('Kraken had removed these coins by then. Pick another coin or period.')
  await breathe()

  const all = ready.map((r) => r.s)
  const run = simulate(x, ready, from, to, costs)
  const p = performance(run, basketReturns(all, from, to))
  const proof = recheck(run, all, costs, p)
  if (proof.problems.length || !(proof.mismatchPct < scoring.mismatchPct))
    throw new Error(`Two calculations disagree: ${proof.problems[0] ?? `${proof.mismatchPct}%`}`)
  await breathe()

  const days = run.daily.length - 1
  const traded = run.trades.length + run.open.length > 0
  const retry = async (other: Strategy, c = costs, delay = 0) => {
    const again = simulate(
      other,
      other === x ? ready : prepare(other, market, known),
      from,
      to,
      c,
      delay,
    )
    await breathe()
    return { netPct: change(again.daily[0], again.daily[days]), trades: again.trades.length }
  }
  const doubled = traded ? await retry(x, { ...costs, multiple: 2 } as typeof costs) : null
  const later = traded ? await retry(x, costs, 1) : null
  const near = []
  if (traded)
    for (const v of variations(x)) near.push({ ...v.change, ...(await retry(v.strategy)) })
  const memory = Math.max(...[...x.buy, ...x.sell].map(lookback))
  const luck = await timing(run, ready, memory, breathe)
  await breathe()

  const cut = (a: number, b: number) => ({
    from: from + a * day,
    to: from + b * day,
    netPct: change(run.daily[a], run.daily[b]),
    holdPct: change(held[a], held[b]),
    trades: run.trades.filter((t) => t.closedAt >= from + a * day && t.closedAt < from + b * day)
      .length,
  })
  const years = []
  for (let year = new Date(from * 1000).getUTCFullYear(); ; year++) {
    const [a, b] = [year, year + 1].map((y) =>
      Math.min(days, Math.max(0, (Date.UTC(y, 0, 1) / 1000 - from) / day)),
    )
    if (a >= days) break
    years.push({ year, ...cut(a, b) })
  }
  const half = Math.floor(days / 2)
  const step = Math.max(1, Math.round(days / 200))
  const [first, end] = [indexAt(all[0], from), indexAt(all[0], to)]
  const start = all[0].start / hour
  const trueFor = (list: Int8Array[]) => share(list, first, end, start, x.every)

  return {
    from,
    to,
    days,
    start: startMoney,
    result: {
      netPct: p.netPct,
      annualPct: p.annualPct,
      worstFallPct: p.maxDrawdownPct,
      trades: p.trades,
      stillOpen: p.stillOpen,
      winPct: p.winPct,
      averageNet: p.trades ? p.dollars.net / p.trades : null,
      averagePct: p.averageNetBp === null ? null : p.averageNetBp / 100,
      medianHoldHours: p.medianHoldHours,
      investedPct: p.exposurePct,
      worstMonth: p.worstMonth,
      /** The same coins held all the time, with the same average amount invested. */
      matchedPct: p.comparatorPct,
      dollars: p.dollars,
    },
    hold: { netPct: change(held[0], held[days]), worstFallPct: maxDrawdown(held) },
    /** Time, account value, and the coins simply held. */
    curve: run.daily.flatMap((value, i) =>
      i % step === 0 || i === days
        ? [[from + i * day, cents(value), cents(held[i])] as [number, number, number]]
        : [],
    ),
    halves: [cut(0, half), cut(half, days)],
    years,
    coins: ready.map(({ s }) => {
      const mine = run.trades.filter((t) => t.symbol === s.symbol)
      const contract = contractFor(s.symbol)
      return {
        coin: contract?.coin ?? s.symbol,
        name: contract?.name ?? s.symbol,
        trades: mine.length,
        net: sum(mine.map((t) => t.net)),
        /** One price a day for the chart, null when there was none. */
        prices: Array.from({ length: days + 1 }, (_, d) => {
          const price = mid(s, first + d * 24)
          return price > 0 ? short(price) : null
        }),
      }
    }),
    stress: { doubled: doubled?.netPct ?? null, later: later?.netPct ?? null },
    withoutBest: withoutBest(run),
    nearby: near,
    luck,
    order: reorder(run.daily),
    /** Percent of checks at which each condition was true, then the whole buy rule. */
    truth: {
      buy: x.buy.map((_, k) =>
        trueFor(ready.map((r) => known.get(`${r.s.symbol} ${JSON.stringify(x.buy[k])}`) ?? r.buy)),
      ),
      sell: x.sell.map((_, k) => trueFor(ready.map((r) => r.sell[k]))),
      all: trueFor(ready.map((r) => r.buy)),
    },
    skipped: run.skipped,
    /** The latest trades, newest first. */
    trades: run.trades
      .slice(-listed)
      .reverse()
      .map((t) => ({
        coin: contractFor(t.symbol)?.coin ?? t.symbol,
        openedAt: t.openedAt,
        closedAt: t.closedAt,
        entry: short(t.entry),
        exit: short(t.exit),
        net: cents(t.net),
        netPct: cents(t.netBp / 100),
        reason: t.reason === 'Contract ended' ? 'ended' : t.reason,
      })),
    open: run.open.map((o) => ({
      coin: contractFor(o.symbol)?.coin ?? o.symbol,
      openedAt: o.openedAt,
      entry: short(o.entry),
      price: short(o.mark),
      netPct: change(o.entry, o.mark),
    })),
  }
}

export type Check = { label: string; need: string; got: string; passed: boolean; doubt: string }

/** Whole versions first, so 1 - 0.96 does not round up to 4.1. */
const inHundred = (n: number, round = Math.round) =>
  `${round(Math.round(n * 1e6) / 1000) / 10} in 100`

/**
 * The questions a profit has to survive. The phone shows the first one that fails as the reason to
 * doubt it, so the most telling come first. The bar for luck rises with the number of ideas the
 * reader has tried, because the best of many random ideas also looks good.
 */
export function checksFor(r: Appraisal, ideas: number): Check[] {
  const { result, halves, stress, nearby, luck, withoutBest: rest } = r
  if (!rest) return []
  const [early, late] = halves.map((h) => h.netPct)
  const worked = nearby.filter((n) => n.netPct > 0).length
  const need = Math.min(0.999, 1 - 0.05 / Math.max(1, ideas))
  const beat = luck?.beat ?? 0
  const checks: Check[] = [
    {
      label: 'Made money after costs',
      need: 'Above 0%',
      got: signed(result.netPct),
      passed: result.netPct > 0,
      doubt: `It lost ${Math.abs(result.netPct).toFixed(1)}% after costs.`,
    },
    {
      label: 'Beat holding the same amount',
      need: `The same coins with ${Math.round(result.investedPct)}% invested all the time`,
      got: `${signed(result.netPct)} against ${signed(result.matchedPct)}`,
      passed: result.netPct > result.matchedPct,
      doubt: `Keeping ${Math.round(result.investedPct)}% in the same coins all the time did better.`,
    },
    {
      label: 'Works without its best trade',
      need: 'Still above 0%',
      got: signed(rest.netPct),
      passed: rest.netPct > 0,
      doubt: `One ${rest.coin} trade made all of the profit. Without it the result would be ${signed(rest.netPct)}.`,
    },
    {
      label: 'Made money in both halves',
      need: 'Above 0% in each',
      got: `${signed(early)}, then ${signed(late)}`,
      passed: early > 0 && late > 0,
      doubt: `It did not make money in the ${early > 0 ? 'second' : 'first'} half of the test.`,
    },
    {
      label: 'Survives doubled costs',
      need: 'Still above 0%',
      got: signed(stress.doubled ?? 0),
      passed: (stress.doubled ?? 0) > 0,
      doubt: `With doubled costs it would have made ${signed(stress.doubled ?? 0)}.`,
    },
  ]
  if (nearby.length)
    checks.push({
      label: 'Works with nearby settings',
      need: 'At least 3 in 4 make money',
      got: `${worked} of ${nearby.length}`,
      passed: worked >= 0.75 * nearby.length,
      doubt: `Only ${worked} of ${nearby.length} nearby settings made money, so these may just fit the past.`,
    })
  checks.push(
    {
      label: 'Better than random timing',
      need: `Beats ${inHundred(need)}${ideas > 1 ? `, after ${ideas} ideas` : ''}`,
      got: inHundred(beat, Math.floor),
      passed: beat >= need,
      doubt: `The same trades on random dates did as well ${inHundred(1 - beat, Math.ceil).replace(' in ', ' times in ')}.`,
    },
    {
      label: 'Enough trades to judge',
      need: `At least ${scoring.minimumTrades}`,
      got: String(result.trades),
      passed: result.trades >= scoring.minimumTrades,
      doubt: `It finished ${result.trades} trade${result.trades === 1 ? '' : 's'}. A few lucky ones could explain a result until there are about ${scoring.minimumTrades}.`,
    },
  )
  return checks
}

/** Too many tests are already waiting. */
export class Busy extends Error {}

/** Runs one test at a time and keeps recent answers, so going back and forth costs nothing. */
export function createFlex(folder: string, say?: (line: string) => void) {
  let market: { savedAt: string; series: Promise<Series[]> } | undefined
  let queue: Promise<unknown> = Promise.resolve()
  let waiting = 0
  const recent = new Map<string, Promise<Appraisal>>()
  const breathe = () => new Promise<void>((resolve) => setImmediate(resolve))
  const manifest = () => readJson(dataFiles(folder).manifest) as Manifest | null

  function load() {
    const saved = manifest()
    if (!saved) throw new Refused('No past prices have been downloaded yet.')
    if (market?.savedAt === saved.savedAt) return market.series
    recent.clear()
    const series = (async () => {
      const list: Series[] = []
      for (const { symbol } of universe) {
        list.push(loadCoin(folder, symbol).series)
        await breathe()
      }
      return list
    })()
    const mine = { savedAt: saved.savedAt, series }
    market = mine
    series.catch(() => {
      if (market === mine) market = undefined
    })
    return series
  }

  return {
    /** What can be tested. Opening the page also starts reading the prices, ready for the test. */
    info() {
      const saved = manifest()
      if (!saved) return { ready: false as const }
      load().catch(() => {})
      return {
        ready: true as const,
        from: plan.from,
        to: plan.exam,
        start: startMoney,
        feePct: costs.taker * 100,
        floorPct: costs.floor * 100,
        coins: universe.map(({ symbol, coin, name }) => {
          const last = saved.contracts.find((c) => c.symbol === symbol)?.lastAt ?? null
          return { coin, name, until: last !== null && last < plan.exam - day ? last : null }
        }),
      }
    },
    async test(x: Strategy, ideas: number) {
      const series = await load()
      const key = JSON.stringify(x)
      let answer = recent.get(key)
      if (!answer) {
        if (waiting >= 3) throw new Busy()
        waiting++
        answer = queue.then(() => appraise(x, series, breathe))
        queue = answer.catch(() => {})
        answer
          .catch((error) => {
            recent.delete(key)
            if (!(error instanceof Refused)) say?.(`Flex bot: a test failed. ${error}`)
          })
          .finally(() => waiting--)
        recent.set(key, answer)
        const oldest = recent.keys().next().value
        if (recent.size > 20 && oldest !== undefined) recent.delete(oldest)
      }
      const found = await answer
      return { ...found, checks: checksFor(found, ideas) }
    },
  }
}
