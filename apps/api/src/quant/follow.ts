import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { settle } from './account.js'
import type { createFlex } from './appraise.js'
import { Refused } from './bot.js'
import { prepare, type Strategy, simulate, startMoney } from './flex.js'
import { emptySeries, indexAt, mid, type Quote, type Series, validQuote } from './history.js'
import type { Kraken } from './kraken.js'
import { contractFor, costs, hour, universe } from './plan.js'
import { createRecord } from './record.js'
import { lookback } from './signals.js'
import { mean, sum } from './stats.js'
import { appendLines, readLines } from './store.js'

// Follows a reader's strategy forward on real prices with pretend money. The strategy is written
// down before the first price it can trade on. After that, its result is worked out from Kraken's
// public record by the same code as the test, so nothing has to keep running and nothing is lost
// while the computer is off. There is no account, key or order here.

const day = 86400
/** Closing quotes are complete soon after the hour. */
const settleSeconds = 90
export const followDays = [30, 90, 180, 365] as const
const mostActive = 5
const shown = 12
/** Funding rules look at the days just before a run, so those are kept like the run itself. */
const recorded = 2 * day

export type Evidence = {
  netPct: number
  holdPct: number
  worstFallPct: number
  winPct: number | null
  trades: number
  days: number
  passed: number
  checks: number
}
type Start = {
  type: 'start'
  id: string
  at: number
  /** First hour it may act on. Always later than `at`. */
  from: number
  to: number
  days: number
  name: string
  strategy: Strategy
  /** Coins Kraken no longer lists, so they were left out. */
  gone: string[]
  evidence: Evidence
}
type Line =
  | Start
  | { type: 'stop'; id: string; at: number }
  /** A new total length, counted from the first hour. */
  | { type: 'extend'; id: string; at: number; days: number }
  | { type: 'end'; id: string; result: Result }

export type Result = {
  checkedAt: number
  value: number
  netPct: number
  holdPct: number
  wins: number
  trades: number
  costs: number
  /** Closed trades by why they were sold. */
  reasons: Record<string, number>
  open: { coin: string; openedAt: number; entry: number; price: number; netPct: number }[]
  closed: {
    coin: string
    openedAt: number
    closedAt: number
    entry: number
    exit: number
    net: number
    netPct: number
    reason: string
  }[]
  curve: [number, number, number][]
}

/** Adding zero turns −0 into 0. */
const cents = (n: number) => Math.round(n * 100) / 100 + 0
const coinOf = (symbol: string) => contractFor(symbol)?.coin ?? symbol

/** Run the strategy from its start to `to` and describe the account at that moment. */
export function resultOf(x: Strategy, market: Series[], from: number, to: number): Result {
  const run = simulate(x, prepare(x, market), from, to, costs)
  const held = market.filter((s) => x.coins.includes(coinOf(s.symbol)))
  const first = indexAt(held[0], from)
  const value = run.values.at(-1) ?? startMoney
  // Equal parts of the same coins from the first hour, never sold and without costs.
  const last = held.map(() => 1)
  const starts = held.map((s) => {
    for (let i = first; i <= first + run.values.length - 1; i++) if (mid(s, i) > 0) return mid(s, i)
    return Number.NaN
  })
  const hold = run.values.map((_, k) => {
    held.forEach((s, c) => {
      const now = mid(s, first + k) / starts[c]
      if (now > 0) last[c] = now
    })
    return startMoney * mean(last)
  })
  const step = Math.ceil(run.values.length / 180)
  return {
    checkedAt: to,
    value: cents(value),
    netPct: (value / startMoney - 1) * 100,
    holdPct: ((hold.at(-1) ?? startMoney) / startMoney - 1) * 100,
    wins: run.trades.filter((t) => t.net > 0).length,
    trades: run.trades.length,
    costs: cents(sum(run.trades.map((t) => t.spread + t.fees + t.floor))),
    reasons: run.trades.reduce<Record<string, number>>((all, t) => {
      all[t.reason] = (all[t.reason] ?? 0) + 1
      return all
    }, {}),
    open: run.open.map((p) => ({
      coin: coinOf(p.symbol),
      openedAt: p.openedAt,
      entry: p.entry,
      price: p.mark,
      netPct: settle({ ...p, exit: p.mark, fees: p.fees + p.floor }).netBp / 100,
    })),
    closed: run.trades
      .slice(-40)
      .reverse()
      .map((t) => ({
        coin: coinOf(t.symbol),
        openedAt: t.openedAt,
        closedAt: t.closedAt,
        entry: t.entry,
        exit: t.exit,
        net: cents(t.net),
        netPct: t.netBp / 100,
        reason: t.reason === 'Contract ended' ? 'ended' : t.reason,
      })),
    curve: run.values.flatMap((v, k) =>
      k % step === 0 || k === run.values.length - 1
        ? [[from + k * hour, cents(v), cents(hold[k])] as [number, number, number]]
        : [],
    ),
  }
}

export type Follow = ReturnType<typeof createFollow>

export function createFollow(options: {
  folder: string
  test: ReturnType<typeof createFlex>['test']
  kraken: Kraken
  clock?: () => number
  say?: (line: string) => void
  /** Longest the page waits for prices, in milliseconds. Work goes on after that. */
  patience?: number
}) {
  const { folder, test, kraken, clock = Date.now, say, patience = 9000 } = options
  const file = join(folder, 'follow', 'log.jsonl')
  const now = () => clock() / 1000
  /** Prices before a run began never change, so they are asked for once. */
  const past = new Map<string, Promise<Quote[]>>()
  const record = createRecord(folder, kraken, say)
  const results = new Map<string, Result>()
  const troubles = new Map<string, string>()
  let working: Promise<void> | null = null
  let starting: Promise<unknown> = Promise.resolve()

  function read() {
    const stops = new Map<string, number>()
    const ends = new Map<string, Result>()
    const longer = new Map<string, number>()
    const starts: Start[] = []
    for (const line of readLines(file).entries as Line[]) {
      if (line.type === 'start') starts.push(line)
      else if (line.type === 'stop') stops.set(line.id, line.at)
      else if (line.type === 'extend') longer.set(line.id, line.days)
      else ends.set(line.id, line.result)
    }
    return starts.map((s) => {
      const stopped = stops.get(s.id)
      // A stop counts from the next full hour, so every run ends on a price everyone can check.
      const days = longer.get(s.id) ?? s.days
      const planned = s.from + days * day
      const to =
        stopped === undefined ? planned : Math.min(planned, Math.ceil(stopped / hour) * hour)
      return {
        ...s,
        days,
        /** The length it began with, when that has changed since. */
        firstDays: s.days,
        to: Math.max(s.from, to),
        stopped: stopped !== undefined,
        final: ends.get(s.id),
      }
    })
  }
  type Run = ReturnType<typeof read>[number]

  const settled = () => Math.floor((now() - settleSeconds) / hour) * hour
  const active = (r: Run) => !r.final && !r.stopped && now() < r.to

  async function seriesFor(symbol: string, r: Run, warm: number, to: number) {
    const start = r.from - warm * hour
    const exact = r.from - recorded
    const key = `${symbol} ${start} ${exact}`
    const older = past.get(key) ?? kraken.hourly(symbol, start - hour, exact)
    past.set(key, older)
    older.catch(() => past.delete(key))
    const [before, hours] = await Promise.all([older, record.hours(symbol, exact, to, settled())])
    const s = emptySeries(symbol, start, (to - start) / hour + 1)
    const shift = (exact - start) / hour
    for (const [name, column] of Object.entries(hours))
      if (column instanceof Float64Array)
        (s[name as keyof Series] as Float64Array).set(column, shift)
    for (const q of before) {
      const i = (q.at + hour - start) / hour
      if (i < 0 || i >= shift || !q.fresh || !validQuote(q)) continue
      s.bid[i] = q.bid
      s.ask[i] = q.ask
    }
    return s
  }

  /** Kraken answered, but without a price for the last hour. Wait for one, unless none will come. */
  function unpriced(market: Series[], r: Run, to: number) {
    const last = Math.max(...market.map((s) => s.bid.findLastIndex((_, i) => mid(s, i) > 0)))
    const silent = market[0].bid.length - 1 - last
    return silent > 0 && (to === r.to ? settled() - to < 2 * day : silent < 24)
  }

  async function update(r: Run) {
    const to = Math.min(r.to, settled())
    if (to <= r.from || results.get(r.id)?.checkedAt === to) return
    const x = r.strategy
    const rules = [...x.buy, ...x.sell]
    // Smoothed averages and missing hours need a little more than the rule's own length.
    const warm = Math.ceil(Math.max(...rules.map(lookback)) * 1.1) + 48
    const needed = new Set(x.coins)
    // The first market always carries Bitcoin's trend.
    if (rules.some((c) => c.kind === 'bitcoin')) needed.add(universe[0].coin)
    // Coins load side by side. What each one finished is saved even when another one fails.
    const loads = await Promise.allSettled(
      universe.map(({ symbol, coin }) =>
        needed.has(coin)
          ? seriesFor(symbol, r, warm, to)
          : emptySeries(symbol, r.from - warm * hour, (to - r.from) / hour + warm + 1),
      ),
    )
    const market = loads.map((x) => {
      if (x.status === 'rejected') throw x.reason
      return x.value
    })
    if (unpriced(market, r, to)) throw new Error('No price for this hour')
    const result = resultOf(x, market, r.from, to)
    results.set(r.id, result)
    if (to === r.to) appendLines(file, [{ type: 'end', id: r.id, result } satisfies Line])
  }

  /** Bring every open run up to the last full hour. Calls made meanwhile share the work. */
  function refresh() {
    working ??= (async () => {
      for (const r of read()) {
        if (r.final) continue
        try {
          await update(r)
          troubles.delete(r.id)
        } catch (error) {
          say?.(`Following ${r.id}: ${error instanceof Error ? error.message : error}`)
          troubles.set(r.id, 'Couldn’t get the latest prices from Kraken. It will catch up later.')
        }
      }
    })().finally(() => {
      working = null
    })
    return working
  }

  function describe(r: Run) {
    const result = r.final ?? results.get(r.id) ?? null
    const over = now() >= r.to || r.stopped
    return {
      id: r.id,
      name: r.name,
      strategy: r.strategy,
      startedAt: r.at,
      from: r.from,
      to: r.to,
      days: r.days,
      firstDays: r.firstDays,
      /** Prices are still being downloaded, so the result shown is older than it could be. */
      catchingUp:
        !!working && !r.final && (result?.checkedAt ?? r.from) < Math.min(r.to, settled()),
      gone: r.gone,
      evidence: r.evidence,
      start: startMoney,
      status: r.stopped
        ? ('stopped' as const)
        : over
          ? ('finished' as const)
          : result
            ? ('running' as const)
            : ('waiting' as const),
      /** The first or next hour whose result will be ready. */
      nextAt: over ? null : Math.max(r.from, settled()) + hour + settleSeconds,
      trouble: r.final ? null : (troubles.get(r.id) ?? null),
      result,
    }
  }

  async function view() {
    await Promise.race([refresh(), wait(patience, undefined, { ref: false })])
    return {
      runs: read().slice(-shown).reverse().map(describe),
      most: mostActive,
      days: [...followDays],
    }
  }

  async function begin(order: { name: string; strategy: Strategy; ideas: number; days: number }) {
    const full = () => {
      if (read().filter(active).length >= mostActive)
        throw new Refused(`You can follow ${mostActive} strategies at once. Stop one first.`)
    }
    full()
    const { prices } = await kraken.ticks()
    const listed = new Set(universe.flatMap((c) => (prices.has(c.symbol) ? [c.coin] : [])))
    const x = { ...order.strategy, year: null }
    const coins = x.coins.filter((c) => listed.has(c))
    if (!coins.length) throw new Refused('Kraken no longer lists these coins. Pick another one.')
    // The exact strategy, coins included, has to have been tested before it can be followed.
    const tested = await test(order.strategy, order.ideas)
    if (!tested.checks.length)
      throw new Refused('It never bought anything in the test, so there is nothing to follow.')
    const at = now()
    const from = (Math.floor(at / hour) + 1) * hour
    const date = new Date(clock()).toISOString().slice(0, 10)
    const today = read().filter((r) => r.id.startsWith(date)).length
    const line: Start = {
      type: 'start',
      id: `${date}-${today + 1}`,
      at,
      from,
      to: from + order.days * day,
      days: order.days,
      name: order.name,
      strategy: { ...x, coins },
      gone: x.coins.filter((c) => !listed.has(c)),
      evidence: {
        netPct: tested.result.netPct,
        holdPct: tested.hold.netPct,
        worstFallPct: tested.result.worstFallPct,
        winPct: tested.result.winPct,
        trades: tested.result.trades,
        days: tested.days,
        passed: tested.checks.filter((c) => c.passed).length,
        checks: tested.checks.length,
      },
    }
    appendLines(file, [line])
    return view()
  }

  return {
    view,
    /** One at a time, so two quick taps cannot start the same run twice over the limit. */
    start(order: Parameters<typeof begin>[0]) {
      const next = starting.then(
        () => begin(order),
        () => begin(order),
      )
      starting = next.catch(() => {})
      return next
    },
    /** Give an open run more time. Its rules, start and results so far stay as they are. */
    extend(id: string, days: number) {
      const r = read().find((k) => k.id === id)
      if (!r || !active(r)) throw new Refused('This run has already ended.')
      if (days <= r.days) throw new Refused('A run can only be made longer.')
      appendLines(file, [{ type: 'extend', id, at: now(), days } satisfies Line])
      return view()
    },
    /** Keep the record going while nobody looks, because Kraken deletes old funding rates. */
    watch(minutes = 60) {
      const look = () =>
        void refresh().catch((error) => say?.(`Following could not be read: ${error}`))
      look()
      const timer = setInterval(look, minutes * 60000)
      timer.unref()
      return () => clearInterval(timer)
    },
    stop(id: string) {
      const r = read().find((k) => k.id === id)
      if (!r || !active(r)) throw new Refused('This run has already ended.')
      appendLines(file, [{ type: 'stop', id, at: now() } satisfies Line])
      return view()
    },
    /** One run with its latest result, for the coach. */
    async find(id: string) {
      await refresh()
      const r = read().find((k) => k.id === id)
      return r && describe(r)
    },
  }
}
