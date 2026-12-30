import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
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
  type Trade,
} from './account.js'
import { addFunding, fundingFor, mid, type Quote, type Series, toHourly } from './history.js'
import type { Verdict } from './judge.js'
import { type Kraken, walk } from './kraken.js'
import { type Costs, contractFor, costs, hour, type Limits, limits, universe } from './plan.js'
import { closeWithdrawn, decide, exitOrder } from './replay.js'
import { codePrint, examFor, latestReport } from './report.js'
import { plain, type RuleId, ruleFor } from './rules.js'
import { mean, sum } from './stats.js'
import { appendLines, Changed, readJson, readLines, save, sizeOf } from './store.js'

// Runs one approved rule forward on live prices with pretend money. It has no account, no key and
// no order endpoint. The log is the only record: the state is rebuilt from it after every restart.

/** Closing quotes are complete soon after the hour. Later than this, the hour is missed. */
const settleSeconds = 90
const lateSeconds = 1800
const entrySeconds = 1800
/** Two hours of silence, plus the few minutes a check may take to begin. */
const silence = limits.silenceHours * hour + 300
const lookback = 8 * 86400

export const runDays = [30, 90, 180, 365] as const
export type Start = {
  type: 'start'
  at: number
  run: string
  rule: RuleId
  version: number
  code: string
  days: number
  expires: number
  equity: number
  coins: string[]
  limits: Limits
  costs: Costs
  /** What the research said when the operator approved this run. */
  evidence: {
    run: string
    trial: string
    verdict: Verdict
    reason: string
    tradesPerMonth: number
    maxDrawdownPct: number
  }
}
type Line = { t: string } & (Start | Event)
type Note = { at: number; text: string }

type Run = {
  start: Start
  account: Account
  /** Boundary of the last hour checked, and the clock when that check finished. */
  checkedHour: number
  seenAt: number
  marks: Record<string, number>
  /** One entry per check: average move of the coins since the last one, and the share invested. */
  moves: number[]
  exposure: number[]
  curve: [number, number][]
  notes: Note[]
}

/** The request is valid but not possible now. */
export class Refused extends Error {}

export type Command =
  | { action: 'start'; rule: RuleId; days: (typeof runDays)[number] }
  | { action: 'stop' | 'allow' | 'resume' | 'end' }

const coinOf = (symbol: string) => contractFor(symbol)?.coin ?? symbol
const dollars = (n: number) =>
  `${n < 0 ? '−' : '+'}$${Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const amount = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 8 })

const halts = {
  silence: 'No check for more than two hours, so new trades are halted.',
  drawdown: `Down ${limits.ladder[limits.ladder.length - 1][0]}% from its high, so new trades are halted.`,
  changed: 'The rules changed since this run began, so new trades are halted.',
}

/** Describe an event before it is applied, while the order it refers to is still pending. */
function describe(e: Start | Event, a: Account): string | null {
  switch (e.type) {
    case 'start':
      return `Started ${ruleFor(e.rule)?.name ?? e.rule} on ${e.coins.length} coins with $${e.equity.toLocaleString('en-US')} of pretend money.`
    case 'order': {
      const coin = coinOf(e.order.symbol)
      const what = e.order.side === 'buy' ? `${coin} buy signal` : `Selling ${coin}`
      return `${what}. ${e.order.reason.replace(/\.?$/, '.')}`
    }
    case 'veto':
      return `${coinOf(e.symbol)} signal skipped. ${e.reason}.`
    case 'cancel': {
      const order = a.pending.get(e.id)
      return order ? `${coinOf(order.symbol)} order cancelled. ${e.reason}.` : null
    }
    case 'fill': {
      const order = a.pending.get(e.id)
      if (!order) return null
      const coin = coinOf(order.symbol)
      if (order.side === 'buy') return `Bought ${amount(e.quantity)} ${coin} at ${plain(e.price)}.`
      const p = a.positions.get(order.symbol)
      const net = p
        ? p.quantity * (e.price - p.entry) -
          (p.fees + p.floor + e.fee + e.floor) +
          p.funding +
          e.funding
        : 0
      return `Sold ${amount(e.quantity)} ${coin} at ${plain(e.price)}. Result ${dollars(net)}.`
    }
    case 'missed':
      return `Missed ${e.hours} hourly ${e.hours === 1 ? 'check' : 'checks'}. ${e.reason}`
    case 'halt':
      return halts[e.reason]
    case 'resume':
      return 'You restarted new trades.'
    case 'kill':
      return 'You stopped new trades.'
    case 'clear':
      return 'You allowed new trades again.'
    case 'end':
      return `Closing every position. ${e.reason}.`
    case 'finish':
      return 'Run ended.'
    default:
      return null
  }
}

function advance(run: Run, line: Line) {
  const at = Date.parse(line.t) / 1000
  const text = describe(line, run.account)
  // A coin can signal every hour while there is no room for it. The log keeps every refusal, and
  // the activity list shows the same one once a day.
  const repeated =
    line.type === 'veto' && run.notes.some((n) => n.text === text && at - n.at < 86400)
  if (text && !repeated) run.notes.push({ at, text })
  if (line.type === 'start') return
  apply(run.account, line)
  // The final sales happen after the last hourly check, so the curve gets one more point.
  if (line.type === 'finish') run.curve.push([line.at, equity(run.account)])
  if (line.type !== 'check') return
  const moves = Object.entries(line.marks).flatMap(([symbol, price]) =>
    run.marks[symbol] > 0 ? [price / run.marks[symbol] - 1] : [],
  )
  run.moves.push(moves.length ? mean(moves) : 0)
  Object.assign(run.marks, line.marks)
  run.exposure.push(invested(run.account) / equity(run.account))
  run.curve.push([line.at, equity(run.account)])
  run.checkedHour = line.at
  run.seenAt = at
}

function openRun(start: Start): Run {
  const boundary = Math.floor(start.at / hour) * hour
  return {
    start,
    account: openAccount(start.at, start.equity),
    // The current hour can still be acted on when the run starts early enough in it.
    checkedHour: start.at - boundary <= lateSeconds ? boundary - hour : boundary,
    seenAt: start.at,
    marks: {},
    moves: [],
    exposure: [],
    curve: [],
    notes: [],
  }
}

export type Bot = ReturnType<typeof createBot>

export function createBot(options: {
  folder: string
  kraken: Kraken
  clock?: () => number
  say?: (line: string) => void
  /** Longest the page waits for live prices, in milliseconds. */
  patience?: number
}) {
  const { folder, kraken, clock = Date.now, say = () => {}, patience = 3000 } = options
  const papers = join(folder, 'paper')
  const now = () => clock() / 1000
  const code = codePrint(['bot', 'kraken'])

  let run: Run | null = null
  let file = ''
  let size = 0
  /** A log that cannot be read is never written to or guessed at. It is read again each time. */
  let damaged = false
  let trouble: Note | null = null
  let loaded: { at: number; all: Series[] } | null = null
  const quotes = new Map<string, Quote[]>()
  type Prices = Awaited<ReturnType<Kraken['ticks']>>['prices']
  let ticks: { at: number; prices: Prices } | null = null
  let asking: Promise<Prices> | null = null
  let timer: NodeJS.Timeout | undefined
  let queue: Promise<unknown> = Promise.resolve()
  let scheduled: Promise<void> | null = null

  function restore() {
    const known = damaged
    damaged = false
    try {
      const pointer = readJson(join(papers, 'latest.json')) as { run?: unknown } | null
      if (!pointer) {
        run = null
        return
      }
      if (typeof pointer.run !== 'string') throw new Error('The current run is not named')
      file = join(papers, pointer.run, 'log.jsonl')
      const log = readLines(file)
      const [first, ...rest] = log.entries as Line[]
      if (first?.type !== 'start') throw new Error('The log does not begin with a start')
      const next = openRun(first)
      advance(next, first)
      for (const line of rest) advance(next, line)
      run = next
      size = log.size
    } catch (error) {
      damaged = true
      if (!known)
        say(`Paper log could not be read: ${error instanceof Error ? error.message : error}`)
    }
  }

  /** Apply events to a copy, save them together, and only then let them count. */
  function change(work: (commit: (e: Event) => void, a: Account) => void) {
    if (!run || damaged) return
    const draft = structuredClone(run)
    const lines: Line[] = []
    work((e) => {
      const line = { t: new Date(clock()).toISOString(), ...e }
      lines.push(line)
      advance(draft, line)
    }, draft.account)
    if (!lines.length) return
    try {
      size = appendLines(file, lines, size)
      run = draft
    } catch (error) {
      // Another process recorded something first. Take its version and decide again next time.
      if (error instanceof Changed) restore()
      else throw error
    }
  }

  /** The newest hour whose closing quotes are complete. */
  const settledHour = () => Math.floor((now() - settleSeconds) / hour) * hour

  /** Completed quotes since the last request, joined to what is already known. */
  async function quotesFor(symbol: string, from: number, to: number) {
    const known = (quotes.get(symbol) ?? []).filter((q) => q.at >= from)
    const last = known.at(-1)
    const covered = last && known[0].at <= from + hour
    // Ask for the last known record again so a repeat of it can be recognised.
    const added = await kraken.quotes(symbol, covered ? last.at : from, to)
    const all = covered ? [...known, ...added.filter((q) => q.at > last.at)] : added
    quotes.set(symbol, all)
    return all
  }

  /** What was known at the boundary `at`, for every coin in the run. Any failure stops the check. */
  async function load(current: Run, at: number) {
    const oldest = Math.min(at, ...[...current.account.positions.values()].map((p) => p.fundedTo))
    const from = Math.min(at - lookback, Math.floor(oldest / hour) * hour)
    if (loaded?.at === at && loaded.all[0].start <= from) return loaded.all
    const all = await Promise.all(
      current.start.coins.map(async (symbol) => {
        const [prices, rates] = await Promise.all([
          quotesFor(symbol, from, at),
          kraken.recentRates(symbol, from),
        ])
        return addFunding(toHourly(symbol, prices, from, (at - from) / hour + 1), rates)
      }),
    )
    loaded = { at, all }
    return all
  }

  /** Live prices of every contract that trades now. Callers at the same moment share one request. */
  async function listed() {
    if (ticks && now() - ticks.at <= 20) return ticks.prices
    asking ??= kraken
      .ticks()
      .then(({ prices }) => {
        ticks = { at: now(), prices }
        return prices
      })
      .finally(() => {
        asking = null
      })
    return asking
  }

  async function check(current: Run, boundary: number) {
    const all = await load(current, boundary)
    const prices = await listed()
    const rule = ruleFor(current.start.rule)
    if (!rule) throw new Error('Unknown rule')
    const i = all[0].bid.length - 1
    const at = now()
    change((commit, a) => {
      const hours = (boundary - current.checkedHour) / hour - 1
      if (hours > 0)
        commit({
          type: 'missed',
          at,
          hours,
          reason: 'The app was not running or prices were unavailable.',
        })
      const marks: Record<string, number> = {}
      const funding: Record<string, number> = {}
      for (const s of all) {
        if (mid(s, i) > 0) marks[s.symbol] = mid(s, i)
        const p = a.positions.get(s.symbol)
        if (p) funding[s.symbol] = fundingFor(s, p.quantity, p.fundedTo, boundary)
      }
      commit({ type: 'check', at: boundary, marks, funding })
      for (const s of all) {
        const last = s.bid.findLastIndex((_, k) => mid(s, k) > 0)
        if (i - last >= 24 && !prices.has(s.symbol))
          closeWithdrawn(a, s, last, at, current.start.costs, commit)
      }
      if (!a.ending) decide(a, rule, all, i, at, commit)
    })
  }

  /** Fill one waiting order from the live order book, read after the decision was saved. */
  async function fill(current: Run, order: Order) {
    if (order.side === 'buy' && now() - order.decidedAt > entrySeconds) {
      change((commit) =>
        commit({ type: 'cancel', at: now(), id: order.id, reason: 'Took too long to fill' }),
      )
      return
    }
    const book = await kraken.book(order.symbol)
    const price = walk(order.side === 'buy' ? book.asks : book.bids, order.quantity)
    const [bid, ask] = [book.bids[0]?.[0], book.asks[0]?.[0]]
    if (!price || !(bid > 0 && ask > bid) || book.at < order.decidedAt) return
    const position = current.account.positions.get(order.symbol)
    let owed = 0
    if (order.side === 'sell' && position) {
      const all = await load(current, settledHour())
      const s = all.find((x) => x.symbol === order.symbol)
      if (s) owed = fundingFor(s, position.quantity, position.fundedTo, book.at)
    }
    const lot = contractFor(order.symbol)?.lot ?? 0
    const quote = { at: book.at, bid, ask, price }
    change((commit) => commit(execute(order, quote, lot, current.start.costs, owed)))
  }

  /** One coin that cannot be filled must not hold up the others. */
  async function fillAll(current: Run) {
    let failure: unknown
    for (const order of current.account.pending.values())
      try {
        await fill(current, order)
      } catch (error) {
        failure ??= error
      }
    if (failure) throw failure
  }

  async function step() {
    if (!run || damaged || sizeOf(file) !== size) restore()
    if (!run || run.account.finished || damaged) return
    const at = now()
    if (run.start.code !== code && run.account.halted !== 'changed')
      change((commit, a) => {
        commit({ type: 'halt', at, reason: 'changed' })
        cancelEntries(a, at, 'Halted', commit)
      })
    if (at - run.seenAt > silence && !run.account.halted && !run.account.ending)
      change((commit, a) => {
        commit({ type: 'halt', at, reason: 'silence' })
        cancelEntries(a, at, 'Halted', commit)
      })
    if (!run.account.ending && at >= run.start.expires)
      change((commit) => commit({ type: 'end', at, reason: 'The time limit was reached' }))

    const boundary = settledHour()
    if (boundary > run.checkedHour && at <= boundary + lateSeconds) await check(run, boundary)
    // Outside the window nothing is decided, but the app can still show how close each coin is.
    else if (!loaded) await load(run, boundary)

    if (run.account.ending)
      change((commit, a) => {
        cancelEntries(a, at, 'Run ended', commit)
        const leaving = new Set([...a.pending.values()].map((o) => o.symbol))
        for (const p of a.positions.values())
          if (!leaving.has(p.symbol))
            commit({ type: 'order', at, order: exitOrder(p, p.mark, at, 'Run ended') })
      })
    await fillAll(run)
    if (run.account.ending && !run.account.positions.size && !run.account.pending.size)
      change((commit) => commit({ type: 'finish', at: now() }))
  }

  /** One thing at a time: commands and timed work never overlap. */
  function serial<T>(job: () => Promise<T>) {
    const next = queue.then(job, job)
    queue = next.catch(() => {})
    return next
  }

  /** Do whatever is due. Calls made while one is still waiting share it. */
  function pump() {
    scheduled ??= serial(async () => {
      scheduled = null
      try {
        await step()
        trouble = null
      } catch (error) {
        const said = error instanceof Error ? error.message : 'Unknown problem'
        // A file error names a path on this computer. That is for the terminal, not for a phone.
        const file = error instanceof Error && 'syscall' in error
        const text = file ? 'The log could not be saved' : said
        if (trouble?.text !== text) say(`Paper bot: ${said}`)
        trouble = { at: now(), text }
      }
    })
    return scheduled
  }

  async function start(rule: RuleId, days: number) {
    if (damaged) throw new Refused('The paper log is damaged. Nothing was changed.')
    if (run && !run.account.finished) throw new Refused('A paper run is already active.')
    const report = latestReport(folder)
    const tested = report?.strategies.find((s) => s.id === rule)
    if (!report || !tested) throw new Refused('Test this strategy on past prices first.')
    if (report.prints.code !== codePrint())
      throw new Refused('The rules changed after the last test. Run the tests again first.')
    const exam = examFor(folder, report.run)?.strategies.find((s) => s.id === rule)
    const { prices } = await kraken.ticks()
    const coins = universe.flatMap((c) => (prices.has(c.symbol) ? [c.symbol] : []))
    if (!coins.length) throw new Error('Kraken lists none of the coins')
    const at = now()
    const day = new Date(clock()).toISOString().slice(0, 10)
    let n = 1
    while (sizeOf(join(papers, `${day}-${n}`, 'log.jsonl'))) n++
    const line: { t: string } & Start = {
      t: new Date(clock()).toISOString(),
      type: 'start',
      at,
      run: `${day}-${n}`,
      rule,
      version: tested.version,
      code,
      days,
      expires: at + days * 86400,
      equity: 10000,
      coins,
      limits,
      costs,
      evidence: {
        run: report.run,
        trial: tested.trial,
        verdict: exam?.verdict ?? tested.verdict,
        reason: exam?.reason ?? tested.reason,
        tradesPerMonth: (tested.result.trades / tested.result.days) * 30,
        maxDrawdownPct: tested.result.maxDrawdownPct,
      },
    }
    appendLines(join(papers, line.run, 'log.jsonl'), [line], 0)
    save(join(papers, 'latest.json'), `${JSON.stringify({ run: line.run })}\n`)
    loaded = null
    restore()
  }

  const active = () => {
    if (damaged) throw new Refused('The paper log is damaged. Nothing was changed.')
    if (!run || run.account.finished) throw new Refused('No paper run is active.')
    return run.account
  }

  return {
    /** Restore the last run and begin checking. Call once, after the server owns its port. */
    begin(every = 30_000) {
      restore()
      timer = setInterval(() => void pump(), every)
      timer.unref()
      void pump()
    },
    close() {
      clearInterval(timer)
      return queue
    },
    pump,
    async command(c: Command) {
      await serial(async () => {
        const at = now()
        if (c.action === 'start') return start(c.rule, c.days)
        const a = active()
        if (a.ending) throw new Refused('This run is already ending.')
        if (c.action === 'stop') {
          if (a.killed) throw new Refused('New trades are already stopped.')
          change((commit, draft) => {
            commit({ type: 'kill', at })
            cancelEntries(draft, at, 'You stopped new trades', commit)
          })
        } else if (c.action === 'allow') {
          if (!a.killed) throw new Refused('New trades are not stopped.')
          change((commit) => commit({ type: 'clear', at }))
        } else if (c.action === 'resume') {
          if (!a.halted) throw new Refused('Nothing is halted.')
          if (a.halted === 'changed')
            throw new Refused('The rules changed. End this run and start a new one.')
          if (at - (run?.seenAt ?? 0) > silence)
            throw new Refused('Prices are still missing. Wait for the next hourly check.')
          change((commit) => commit({ type: 'resume', at }))
        } else change((commit) => commit({ type: 'end', at, reason: 'You ended the run' }))
      })
      // Act on it now instead of waiting for the timer.
      void pump()
    },
    view: () => view(),
  }

  async function view() {
    if (damaged) return { status: 'damaged' as const }
    // A check can finish while live prices are on their way. The page describes one moment.
    const current = run
    if (!current) return { status: 'idle' as const }
    const { start: s, account: a } = current
    const rule = ruleFor(s.rule)
    const held = [...a.positions.values()]
    // Live prices are for display only. Decisions use the hourly check, exactly as in the test.
    // When they are slow, the page shows the last check instead of waiting.
    const live =
      a.checks && !a.finished
        ? await Promise.race([listed(), wait(patience, null, { ref: false })]).catch(() => null)
        : null
    const priceOf = (symbol: string, fallback: number) => {
      const tick = live?.get(symbol)
      return tick ? (tick.bid + tick.ask) / 2 : fallback
    }
    const value = a.cash + sum(held.map((p) => p.quantity * (priceOf(p.symbol, p.mark) - p.entry)))
    const share = current.exposure.length ? mean(current.exposure) : 0
    let mix = s.equity
    const curve = current.curve.map(([at, own], k): [number, number, number] => {
      mix *= 1 + (current.moves[k] ?? 0) * share
      return [at, own, mix]
    })
    if (live && ticks) {
      // End both lines at the live prices, so the chart agrees with the value shown above it.
      const moves = Object.entries(current.marks).flatMap(([symbol, mark]) =>
        live.has(symbol) ? [priceOf(symbol, mark) / mark - 1] : [],
      )
      if (moves.length) mix *= 1 + mean(moves) * share
      curve.push([ticks.at, value, mix])
    }
    const step = Math.ceil(curve.length / 180)
    const net = (t: Trade) => t.net
    const boundary = Math.floor(now() / hour) * hour
    const due = boundary > current.checkedHour && now() <= boundary + lateSeconds
    // An hour is lost once it is too late to check it. The log only says so at the next check.
    const until = a.finished ? (curve.at(-1)?.[0] ?? s.at) : now()
    const closed = Math.floor((until - lateSeconds) / hour) * hour
    const lost = Math.max(0, (closed - current.checkedHour) / hour)
    return {
      status: a.finished
        ? ('finished' as const)
        : a.ending
          ? ('ending' as const)
          : blocked(a)
            ? ('paused' as const)
            : ('running' as const),
      run: s.run,
      rule: s.rule,
      name: rule?.name ?? s.rule,
      evidence: s.evidence,
      startedAt: s.at,
      expiresAt: s.expires,
      days: s.days,
      coins: s.coins.map(coinOf),
      blocked: a.finished || a.ending ? null : blocked(a),
      halted: a.halted,
      stopped: a.killed,
      start: s.equity,
      equity: value,
      valuedAt: curve.at(-1)?.[0] ?? s.at,
      netPct: (value / s.equity - 1) * 100,
      comparatorPct: (mix / s.equity - 1) * 100,
      drawdownPct: drawdownPct(a),
      todayPct: (value / a.dayOpen - 1) * 100,
      investedPct: (invested(a) / equity(a)) * 100,
      riskUsd: sum(held.map((p) => p.risk)),
      checks: a.checks,
      missed: a.missed + lost,
      lastCheckAt: a.checks ? current.checkedHour : null,
      nextCheckAt: a.finished ? null : (due ? boundary : boundary + hour) + settleSeconds,
      trouble,
      positions: held.map((p) => {
        const price = priceOf(p.symbol, p.mark)
        const result = p.quantity * (price - p.entry) - p.fees - p.floor + p.funding
        return {
          coin: coinOf(p.symbol),
          name: contractFor(p.symbol)?.name ?? p.symbol,
          quantity: p.quantity,
          planned: p.planned,
          entry: p.entry,
          price,
          stop: p.stop,
          risk: p.risk,
          value: p.quantity * price,
          net: result,
          netPct: (result / (p.quantity * p.entry)) * 100,
          openedAt: p.openedAt,
          why: p.why,
          leaving: [...a.pending.values()].some((o) => o.symbol === p.symbol),
        }
      }),
      waiting: [...a.pending.values()]
        .filter((o) => o.side === 'buy')
        .map((o) => ({ coin: coinOf(o.symbol), quantity: o.quantity, price: o.price })),
      watchedAt: loaded?.at ?? null,
      watch: (loaded?.all ?? [])
        .filter((x) => mid(x, x.bid.length - 1) > 0 && !a.positions.has(x.symbol))
        .map((x) => ({
          coin: coinOf(x.symbol),
          price: mid(x, x.bid.length - 1),
          text: rule?.watch(x, x.bid.length - 1) ?? '',
        })),
      totals: {
        trades: a.trades.length,
        wins: a.trades.filter((t) => t.net > 0).length,
        net: sum(a.trades.map(net)),
        costs: sum(a.trades.map((t) => t.spread + t.fees + t.floor)),
        funding: sum(a.trades.map((t) => t.funding)),
        /** Trades that lost more than the plan allowed, usually after a price gap. */
        overPlan: a.trades.filter((t) => t.net < -t.risk).length,
      },
      trades: a.trades
        .slice(-40)
        .reverse()
        .map((t) => ({
          coin: coinOf(t.symbol),
          quantity: t.quantity,
          openedAt: t.openedAt,
          closedAt: t.closedAt,
          planned: t.planned,
          entry: t.entry,
          exit: t.exit,
          stop: t.stop,
          risk: t.risk,
          net: t.net,
          netPct: t.netBp / 100,
          costs: t.spread + t.fees + t.floor,
          funding: t.funding,
          worstPct: t.worstBp / 100,
          why: t.why,
          reason: t.reason,
        })),
      refused: { ...a.vetoes },
      curve: curve.filter((_, k) => k % step === 0 || k === curve.length - 1),
      activity: current.notes.slice(-40).reverse(),
    }
  }
}

export type BotView = Awaited<ReturnType<Bot['view']>>
