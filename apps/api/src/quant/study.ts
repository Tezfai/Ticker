import { chargeFor, settle } from './account.js'
import {
  bucket,
  fundingFor,
  mid,
  nextQuote,
  type Quote,
  type Rate,
  type Series,
  timeAt,
} from './history.js'
import { costs, hour, plan } from './plan.js'
import { deviation, mean, quantile, random } from './stats.js'

// One narrow question, frozen before any result was seen. See `settings` for every choice.
export const study = {
  id: 'btc-funding',
  version: 1,
  symbol: 'PF_XBTUSD',
  question:
    'Does Bitcoin rebound more in the four hours after a sharp one-hour drop when funding was unusually high?',
  settings: {
    dropPct: 2,
    quietHours: 4,
    holdHours: 4,
    lookbackDays: 90,
    percentile: 0.9,
    orderUsd: 1000,
    arrivalSeconds: 300,
    maxWaitSeconds: 1800,
    laterFillSeconds: 3600,
    bands: [2, 3, 5],
    blockDays: 14,
    otherBlockDays: [7, 28],
    resamples: 10000,
    seed: 20261225,
    minimumEvents: 20,
    minimumBlocks: 8,
    minimumUsable: 0.95,
  },
}

export type Split = 'development' | 'validation' | 'exam'
export const splits: Record<Split, [number, number]> = {
  development: [plan.from, plan.validation],
  validation: [plan.validation, plan.exam],
  exam: [plan.exam, plan.to],
}

type Fill = { from: number; at: number; bid: number; ask: number; price: number }
export type StudyEvent = {
  at: number
  dropPct: number
  before: number
  after: number
  group: 'high' | 'other' | null
  excluded: string | null
  rate: { at: number; value: number; threshold: number; compared: number } | null
  entry: Fill | null
  exit: Fill | null
  bp: { move: number; spread: number; fees: number; funding: number; net: number } | null
  /** Net when fee, spread and slippage are never less than 10 bp a side. */
  flooredBp: number | null
}

const s = study.settings

/**
 * Compare the last rate published strictly before `at` with the 90 days before it. An hour in which
 * the exchange published for no contract is not a gap. An hour missing only here is.
 */
export function classify(rates: Map<number, number>, calendar: Set<number>, at: number) {
  let published = at - hour
  while (!rates.has(published) && published > at - 4 * hour) published -= hour
  const value = rates.get(published)
  if (value === undefined) return null
  const compared: number[] = []
  let expected = 0
  for (let h = published - s.lookbackDays * 86400; h < published; h += hour) {
    if (!calendar.has(h)) continue
    expected++
    const rate = rates.get(h)
    if (rate !== undefined) compared.push(rate)
  }
  if (expected < 0.99 * s.lookbackDays * 24 || compared.length < expected) return null
  const threshold = quantile(compared, s.percentile)
  return { at: published, value, threshold, compared: compared.length }
}

/** Fills must follow the signal, and the hold is measured from the actual entry. */
export function clockErrors(e: Pick<StudyEvent, 'at' | 'entry' | 'exit'>) {
  const errors: string[] = []
  if (e.entry && e.entry.from <= e.at) errors.push('Entry quote is not after the signal')
  if (e.entry && e.exit && e.exit.from < e.entry.at + s.holdHours * hour)
    errors.push('Exit quote is less than four hours after the entry')
  return errors
}

export type StudyInput = {
  /** Hourly closes and funding for the contract. */
  series: Series
  /** Usable five-minute quotes in time order. */
  quotes: Quote[]
  /** Published funding, reaching at least 90 days before the first event. */
  rates: Rate[]
  /** Hours in which the exchange published funding for any contract. */
  calendar: Set<number>
}

export function findEvents(input: StudyInput, split: Split, arrival = s.arrivalSeconds) {
  const { series, quotes, calendar } = input
  const [from, to] = splits[split]
  const rates = new Map(input.rates.map((r) => [r.at, r.relative]))
  const counts = { hours: 0, missingPairs: 0, checked: 0, drops: 0, quietHours: 0, quietDrops: 0 }
  const events: StudyEvent[] = []
  let quietUntil = 0
  // Walk the whole history so the quiet period after a drop carries across a split boundary.
  for (let at = timeAt(series, 1); at < to; at += hour) {
    const inside = at >= from
    if (inside) counts.hours++
    const i = (at - series.start) / hour
    const before = mid(series, i - 1)
    const after = mid(series, i)
    if (!(before > 0 && after > 0)) {
      if (inside) counts.missingPairs++
      continue
    }
    const isDrop = after / before - 1 <= -s.dropPct / 100
    if (at < quietUntil) {
      if (inside) counts.quietHours++
      if (inside && isDrop) counts.quietDrops++
      continue
    }
    if (inside) counts.checked++
    if (!isDrop) continue
    quietUntil = at + (s.quietHours + 1) * hour
    if (!inside) continue
    counts.drops++
    events.push(measure(at, before, after))
  }

  function measure(at: number, before: number, after: number): StudyEvent {
    const rate = classify(rates, calendar, at)
    const event: StudyEvent = {
      at,
      before,
      after,
      dropPct: (1 - after / before) * 100,
      group: rate ? (rate.value > rate.threshold ? 'high' : 'other') : null,
      excluded: rate ? null : 'Funding history incomplete',
      rate,
      entry: null,
      exit: null,
      bp: null,
      flooredBp: null,
    }
    const drop = (reason: string) => ({ ...event, excluded: event.excluded ?? reason })
    const fill = (earliest: number, side: 'buy' | 'sell'): Fill | string => {
      if (earliest + bucket > to) return 'Crosses a split'
      const quote = nextQuote(quotes, earliest, s.maxWaitSeconds)
      if (!quote) return side === 'buy' ? 'No entry quote' : 'No exit quote'
      if (quote.at + bucket > to) return 'Crosses a split'
      return {
        from: quote.at,
        at: quote.at + bucket,
        bid: quote.bid,
        ask: quote.ask,
        price: quote[side],
      }
    }
    const entry = fill(at + arrival, 'buy')
    if (typeof entry === 'string') return drop(entry)
    event.entry = entry
    const exit = fill(entry.at + s.holdHours * hour, 'sell')
    if (typeof exit === 'string') return drop(exit)
    event.exit = exit

    const quantity = s.orderUsd / entry.price
    const entryMid = (entry.bid + entry.ask) / 2
    const exitMid = (exit.bid + exit.ask) / 2
    const venue = { taker: costs.taker, floor: 0 }
    const legs = [
      [entry.price, entryMid],
      [exit.price, exitMid],
    ] as const
    const fees = legs.reduce((n, [p, m]) => n + chargeFor(quantity, p, m, venue).fee, 0)
    const spread = legs.reduce((n, [p, m]) => n + chargeFor(quantity, p, m, venue).spread, 0)
    const floor = legs.reduce((n, [p, m]) => n + chargeFor(quantity, p, m, costs).floor, 0)
    const funding = fundingFor(series, quantity, entry.at, exit.at)
    const trade = { quantity, entry: entry.price, exit: exit.price, fees, funding }
    const scale = 10000 / (quantity * entry.price)
    event.bp = {
      move: quantity * (exitMid - entryMid) * scale,
      spread: -spread * scale,
      fees: -fees * scale,
      funding: funding * scale,
      net: settle(trade).netBp,
    }
    event.flooredBp = settle({ ...trade, fees: fees + floor }).netBp
    return event
  }
  return { counts, events }
}

type Scored = { at: number; group: 'high' | 'other'; net: number; dropPct: number }

const difference = (events: Scored[]) => {
  const high = events.filter((e) => e.group === 'high').map((e) => e.net)
  const other = events.filter((e) => e.group === 'other').map((e) => e.net)
  return high.length && other.length ? mean(high) - mean(other) : null
}

/** Resample whole stretches of time, empty ones included, so clustered drops stay together. */
export function blockInterval(events: Scored[], from: number, to: number, blockDays: number) {
  const size = blockDays * 86400
  const total = Math.ceil((to - from) / size)
  const blocks = Array.from({ length: total }, () => ({ high: 0, highs: 0, other: 0, others: 0 }))
  for (const e of events) {
    const b = blocks[Math.floor((e.at - from) / size)]
    if (e.group === 'high') {
      b.high += e.net
      b.highs++
    } else {
      b.other += e.net
      b.others++
    }
  }
  const next = random(s.seed + blockDays)
  const results: number[] = []
  let undefinedDraws = 0
  for (let r = 0; r < s.resamples; r++) {
    let high = 0
    let highs = 0
    let other = 0
    let others = 0
    for (let k = 0; k < total; k++) {
      const b = blocks[Math.floor(next() * total)]
      high += b.high
      highs += b.highs
      other += b.other
      others += b.others
    }
    if (highs && others) results.push(high / highs - other / others)
    else undefinedDraws++
  }
  return {
    blockDays,
    blocks: total,
    highBlocks: blocks.filter((b) => b.highs).length,
    otherBlocks: blocks.filter((b) => b.others).length,
    undefinedDraws,
    low: results.length ? quantile(results, 0.025) : null,
    high: results.length ? quantile(results, 0.975) : null,
  }
}

const describe = (values: number[]) =>
  values.length
    ? {
        count: values.length,
        mean: mean(values),
        median: quantile(values, 0.5),
        spread: values.length > 1 ? deviation(values) : null,
      }
    : { count: 0, mean: null, median: null, spread: null }

export type StudyResult = ReturnType<typeof runStudy>

export function runStudy(input: StudyInput, split: Split) {
  const [from, to] = splits[split]
  const { counts, events } = findEvents(input, split)
  const usable = events.filter((e) => !e.excluded && e.bp && e.group)
  const scored: Scored[] = usable.map((e) => ({
    at: e.at,
    group: e.group ?? 'other',
    net: e.bp?.net ?? 0,
    dropPct: e.dropPct,
  }))
  const excluded: Record<string, number> = {}
  for (const e of events) if (e.excluded) excluded[e.excluded] = (excluded[e.excluded] ?? 0) + 1

  const group = (name: 'high' | 'other') => {
    const mine = usable.filter((e) => e.group === name)
    const part = (key: 'move' | 'spread' | 'fees' | 'funding' | 'net') =>
      mine.length ? mean(mine.map((e) => e.bp?.[key] ?? 0)) : null
    return {
      count: mine.length,
      move: part('move'),
      spread: part('spread'),
      fees: part('fees'),
      funding: part('funding'),
      net: part('net'),
      floored: mine.length ? mean(mine.map((e) => e.flooredBp ?? 0)) : null,
      drops: describe(mine.map((e) => e.dropPct)),
    }
  }
  const high = group('high')
  const other = group('other')
  const main = blockInterval(scored, from, to, s.blockDays)
  const enough =
    Math.min(high.count, other.count) >= s.minimumEvents &&
    Math.min(main.highBlocks, main.otherBlocks) >= s.minimumBlocks &&
    main.undefinedDraws <= (1 - s.minimumUsable) * s.resamples

  const later = findEvents(input, split, s.laterFillSeconds).events.filter(
    (e) => !e.excluded && e.bp && e.group,
  )
  const best = usable.toSorted((a, b) => (b.bp?.net ?? 0) - (a.bp?.net ?? 0))[0]
  const traced =
    best && (best.bp?.net ?? 0) > 0
      ? best
      : usable.toSorted((a, b) => (a.bp?.net ?? 0) - (b.bp?.net ?? 0))[0]
  const bands = s.bands.map((low, i) => {
    const top = s.bands[i + 1] ?? null
    const inside = scored.filter((e) => e.dropPct >= low && (top === null || e.dropPct < top))
    const side = (name: 'high' | 'other') =>
      describe(inside.filter((e) => e.group === name).map((e) => e.net))
    return { from: low, to: top, high: side('high'), other: side('other') }
  })
  const delta = difference(scored)
  return {
    split,
    from,
    to,
    counts,
    excluded,
    completed: usable.length,
    high,
    other,
    difference: delta,
    interval: main,
    otherIntervals: s.otherBlockDays.map((days) => blockInterval(scored, from, to, days)),
    withoutBest: best ? difference(scored.filter((e) => e.at !== best.at)) : null,
    laterFills: difference(
      later.map((e) => ({
        at: e.at,
        group: e.group ?? 'other',
        net: e.bp?.net ?? 0,
        dropPct: e.dropPct,
      })),
    ),
    bands,
    clockErrors: usable.reduce((n, e) => n + clockErrors(e).length, 0),
    outcome: !enough
      ? ('insufficient' as const)
      : (main.low ?? 0) <= 0 && (main.high ?? 0) >= 0
        ? ('unresolved' as const)
        : (delta ?? 0) > 0
          ? ('higher' as const)
          : ('lower' as const),
    trace: traced ?? null,
  }
}
