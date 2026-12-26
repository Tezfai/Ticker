import type { Pair } from './compare'
import { when } from './crypto'

// The API works in unix seconds, percentages, dollars and basis points (hundredths of a percent).
// Every field is checked here, and one wrong field rejects the whole answer.

export type Read<T> = (value: unknown) => T
function fail(): never {
  throw new Error('Invalid Quant Lab data')
}
export const text: Read<string> = (v) => (typeof v === 'string' ? v : fail())
export const flag: Read<boolean> = (v) => (typeof v === 'boolean' ? v : fail())
export const num: Read<number> = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : fail())
export const maybe =
  <T>(read: Read<T>): Read<T | null> =>
  (v) =>
    v === null || v === undefined ? null : read(v)
export const list =
  <T>(read: Read<T>): Read<T[]> =>
  (v) =>
    Array.isArray(v) ? v.map((x) => read(x)) : fail()
export const one =
  <T extends string>(...allowed: T[]): Read<T> =>
  (v) =>
    allowed.find((x) => x === v) ?? fail()
export const shape =
  <T extends Record<string, Read<unknown>>>(
    fields: T,
  ): Read<{ [K in keyof T]: ReturnType<T[K]> }> =>
  (v) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) return fail()
    const given = v as Record<string, unknown>
    return Object.fromEntries(
      Object.entries(fields).map(([key, read]) => [key, read(given[key])]),
    ) as { [K in keyof T]: ReturnType<T[K]> }
  }
/** Time, account value, and the same coins simply held. */
export const curve = list((v): [number, number, number] => {
  const [at, own, held] = list(num)(v)
  return held === undefined ? fail() : [at, own, held]
})
const range: Read<[number, number] | null> = (v) => {
  const [low, high] = list(maybe(num))(v)
  return typeof low === 'number' && typeof high === 'number' ? [low, high] : null
}

const verdict = one('rejected', 'blocked', 'accepted')
export type Verdict = ReturnType<typeof verdict>

const result = shape({
  days: num,
  netPct: num,
  annualPct: num,
  sharpe: maybe(num),
  maxDrawdownPct: num,
  worstMonth: maybe(shape({ month: text, pct: num })),
  trades: num,
  stillOpen: num,
  winPct: maybe(num),
  medianHoldHours: maybe(num),
  exposurePct: num,
  dollars: shape({ move: num, spread: num, fees: num, floor: num, funding: num, net: num }),
  comparatorPct: num,
  excessAnnualPct: num,
  excessRangePct: range,
  tStat: maybe(num),
})
const slice = shape({
  label: text,
  from: num,
  to: num,
  netPct: num,
  comparatorPct: num,
  trades: num,
})
const strategy = shape({
  id: text,
  trial: text,
  name: text,
  summary: text,
  card: shape({
    claim: text,
    otherSide: text,
    recurs: text,
    persists: text,
    alternative: text,
    falsifier: text,
    source: maybe(shape({ label: text, url: text })),
  }),
  verdict,
  reason: text,
  gates: list(shape({ label: text, need: text, got: text, passed: flag })),
  result,
  parts: list(slice),
  years: list(slice),
  coins: list(shape({ coin: text, name: text, trades: num, net: num })),
  stress: list(shape({ label: text, netPct: num, maxDrawdownPct: num, trades: num })),
  curve,
  trace: maybe(
    shape({
      coin: text,
      quantity: num,
      signalAt: num,
      why: text,
      planned: num,
      entry: shape({ at: num, price: num }),
      exit: shape({ at: num, price: num, reason: text }),
      move: num,
      spread: num,
      costs: num,
      funding: num,
      net: num,
    }),
  ),
  withoutBestPct: num,
  integrity: shape({ leaks: num, checks: num }),
  exam: maybe(result),
})
export type Strategy = ReturnType<typeof strategy>

const group = shape({ count: num, net: maybe(num) })
const outcome = one('insufficient', 'unresolved', 'higher', 'lower')
export type Outcome = ReturnType<typeof outcome>
const part = shape({
  split: one('development', 'validation', 'exam'),
  from: num,
  to: num,
  high: group,
  other: group,
  difference: maybe(num),
  interval: shape({ low: maybe(num), high: maybe(num) }),
  outcome,
})
export type StudyPart = ReturnType<typeof part>

const research = shape({
  terms: shape({
    equity: num,
    orderUsd: num,
    coins: num,
    lossPct: num,
    dailyLossPct: num,
    haltPct: num,
    silenceHours: num,
    feePct: num,
    floorPct: num,
  }),
  report: shape({
    createdAt: text,
    from: num,
    to: num,
    sealed: shape({ from: num, to: num }),
    prints: shape({ data: text, code: text }),
    trials: num,
    bar: num,
    tookMs: num,
    replayedHours: num,
    coverage: shape({
      quotes: num,
      hours: num,
      missingCloses: num,
      fundingHours: num,
      fundingGaps: num,
      coins: list(shape({ coin: text, name: text, lastAt: maybe(num) })),
    }),
    controls: shape({
      noise: shape({ runs: num, passed: num }),
      planted: shape({ expectedBp: num, measuredBp: num, trades: num, found: flag }),
      cheater: shape({ caught: num }),
    }),
    strategies: list(strategy),
    study: shape({
      id: text,
      trial: text,
      question: text,
      settings: shape({ minimumEvents: num }),
      parts: list(part),
      text,
    }),
  }),
  current: flag,
  exam: maybe(shape({ reviewer: text, openedAt: text, study: part })),
  ledger: list(
    shape({ trial: text, id: text, version: num, at: text, runs: num, result: maybe(text) }),
  ),
  notes: list(shape({ at: text, text })),
})
export type Research = ReturnType<typeof research>
export type Terms = Research['terms']

/** The last test, or null when none has been run yet. */
export function parseResearch(v: unknown): Research | null {
  const { report } = shape({ report: (x) => x })(v)
  return report === null ? null : research(v)
}

const paperRun = shape({
  rule: text,
  name: text,
  evidence: shape({
    verdict,
    reason: text,
    tradesPerMonth: num,
    maxDrawdownPct: num,
  }),
  startedAt: num,
  expiresAt: num,
  days: num,
  coins: list(text),
  blocked: maybe(text),
  halted: maybe(one('drawdown', 'silence', 'changed')),
  stopped: flag,
  start: num,
  equity: num,
  valuedAt: num,
  netPct: num,
  comparatorPct: num,
  drawdownPct: num,
  investedPct: num,
  riskUsd: num,
  checks: num,
  missed: num,
  nextCheckAt: maybe(num),
  trouble: maybe(shape({ at: num, text })),
  positions: list(
    shape({
      coin: text,
      name: text,
      quantity: num,
      planned: num,
      entry: num,
      price: num,
      stop: num,
      risk: num,
      net: num,
      netPct: num,
      openedAt: num,
      why: text,
      leaving: flag,
    }),
  ),
  waiting: list(shape({ coin: text, quantity: num, price: num })),
  watchedAt: maybe(num),
  watch: list(shape({ coin: text, price: num, text })),
  totals: shape({ trades: num, wins: num, net: num, costs: num, funding: num, overPlan: num }),
  trades: list(
    shape({
      coin: text,
      openedAt: num,
      closedAt: num,
      planned: num,
      entry: num,
      exit: num,
      risk: num,
      net: num,
      netPct: num,
      costs: num,
      funding: num,
      why: text,
      reason: text,
    }),
  ),
  curve,
  activity: list(shape({ at: num, text })),
})
export type PaperRun = ReturnType<typeof paperRun> & {
  status: 'running' | 'paused' | 'ending' | 'finished'
}
export type Paper = { status: 'idle' | 'damaged' } | PaperRun

export function parsePaper(v: unknown): Paper {
  const { status } = shape({
    status: one('idle', 'damaged', 'running', 'paused', 'ending', 'finished'),
  })(v)
  return status === 'idle' || status === 'damaged' ? { status } : { ...paperRun(v), status }
}
export const runOf = (paper: Paper | undefined) => (paper && 'rule' in paper ? paper : null)

export type PaperCommand =
  { action: 'start'; rule: string; days: number } | { action: 'stop' | 'allow' | 'resume' | 'end' }

/** The bot understood the request and said no, with a reason worth showing. */
export class PaperRefused extends Error {}

export async function sendPaper(
  origin: string | undefined,
  command: PaperCommand,
  signal?: AbortSignal,
): Promise<Paper> {
  if (!origin) throw new Error('Missing API address')
  const response = await fetch(`${origin}/v1/quant/bot`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(command),
    signal,
    cache: 'no-store',
    redirect: 'error',
  })
  if (response.status === 409)
    throw new PaperRefused(shape({ message: text })(await response.json()).message)
  if (!response.ok) throw new Error(`Paper bot responded ${response.status}`)
  return parsePaper(await response.json())
}

/** A signed percentage with a real minus sign and no signed zero. */
export function pct(value: number, digits = 1) {
  const size = Math.abs(value).toFixed(digits)
  return `${Number(size) === 0 ? '' : value > 0 ? '+' : '−'}${size}%`
}
/** Dollars. Signed amounts are gains and losses. */
export function usd(value: number, { signed = false, cents = false } = {}) {
  const digits = cents ? 2 : 0
  const size = Math.abs(value).toLocaleString('en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })
  const zero = !/[1-9]/.test(size)
  return `${zero ? '' : value < 0 ? '−' : signed ? '+' : ''}$${size}`
}
/** Whole numbers, and coin amounts down to the smallest order Kraken takes. */
export const count = (value: number) => value.toLocaleString('en-US', { maximumFractionDigits: 8 })
/** Six significant digits and never less than cents, as the paper bot writes its own prices. */
export const exact = (price: number) =>
  `$${price.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: Math.max(2, 5 - Math.floor(Math.log10(price))),
  })}`
export function holdTime(hours: number) {
  if (hours >= 47.5) return `${Number((hours / 24).toFixed(1))} days`
  const whole = Math.round(hours)
  return whole === 1 ? '1 hour' : `${whole} hours`
}

// Tests are dated in UTC because the exchange day starts there. Live runs use the phone's own time.
const utc = (options: Intl.DateTimeFormatOptions) => {
  const format = new Intl.DateTimeFormat('en-US', { ...options, timeZone: 'UTC' })
  return (at: number) => format.format(at * 1000)
}
export const monthYear = utc({ month: 'short', year: 'numeric' })
export const utcDay = utc({ month: 'short', day: 'numeric', year: 'numeric' })
const clock = utc({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
export const utcTime = (at: number) => `${utcDay(at)}, ${clock(at)} UTC`
export const localTime = (at: number) => when(new Date(at * 1000).toISOString())
const daysIn = (x: { from: number; to: number }) => Math.round((x.to - x.from) / 86400)

/** Both lines as percent change from the starting amount. */
export const pairOf = (points: [number, number, number][], start: number): Pair => [
  points.map(([, own]) => (own / start - 1) * 100),
  points.map(([, , held]) => (held / start - 1) * 100),
]

export const verdicts: Record<Verdict, string> = {
  rejected: 'Rejected',
  blocked: 'Needs a reviewer',
  accepted: 'Passed',
}

/** How far down the ordered checks a strategy got, then how strong its evidence was. */
export function strongest(strategies: Strategy[]): Strategy | undefined {
  const reached = (x: Strategy) => {
    const failed = x.gates.findIndex((g) => !g.passed)
    return failed < 0 ? x.gates.length : failed
  }
  const score = (x: Strategy) => x.result.tStat ?? Number.NEGATIVE_INFINITY
  return [...strategies].sort((a, b) => reached(b) - reached(a) || score(b) - score(a))[0]
}

export const capital = (words: string) => words.charAt(0).toUpperCase() + words.slice(1)

/** What the headline number hides. Empty when nothing stands out. */
export function doubts(x: Strategy) {
  const profit = x.result.dollars.net
  if (profit <= 0) return ''
  const said: string[] = []
  if (x.trace && x.trace.net >= profit / 5)
    said.push(`one ${x.trace.coin} trade made ${usd(x.trace.net)} of the ${usd(profit)} profit`)
  const last = x.parts.at(-1)
  if (last && last.netPct < 0)
    said.push(`the test’s last ${daysIn(last)} days lost ${Math.abs(last.netPct).toFixed(1)}%`)
  return said.length ? `${capital(said.join(', and '))}.` : ''
}

export function headline(strategies: Strategy[]) {
  const total = strategies.length
  const having = (v: Verdict) => strategies.filter((x) => x.verdict === v).length
  if (having('accepted')) return `${having('accepted')} of ${total} strategies passed.`
  if (having('blocked')) return `${having('blocked')} of ${total} strategies need a reviewer.`
  return `${total} strategies tested. None passed.`
}

/** One reading for the whole study. The practice periods have to agree. */
export function studyOutcome(parts: StudyPart[]): Outcome {
  const said = parts.map((p) => p.outcome)
  if (!said.length || said.includes('insufficient')) return 'insufficient'
  return said.every((x) => x === said[0]) ? said[0] : 'unresolved'
}
export const outcomes: Record<Outcome, string> = {
  insufficient: 'Too few events to tell.',
  unresolved: 'No clear difference.',
  higher: 'A stronger rebound after high funding.',
  lower: 'A weaker rebound after high funding.',
}
export const partName = (p: StudyPart) =>
  p.split === 'exam'
    ? 'Sealed period'
    : `${p.split === 'development' ? 'First' : 'Next'} ${daysIn(p)} days`

/** Why the study cannot answer yet, or how to read the answer it has. */
export function studyReason(parts: StudyPart[], needed: number) {
  const said = studyOutcome(parts)
  if (said === 'insufficient') {
    const short = parts.filter((p) => p.outcome === 'insufficient')
    const counts = short.map((p) => {
      const few = p.high.count <= p.other.count
      return `${partName(p).replace(/^\w/, (x) => x.toLowerCase())} had ${few ? p.high.count : p.other.count} ${few ? 'after high funding' : 'at other times'}`
    })
    return `Each group needs at least ${needed} drops. The ${counts.join(', and the ')}.`
  }
  return said === 'unresolved'
    ? 'The range of likely differences includes zero, so either group could be the better one.'
    : 'The whole range of likely differences is on one side of zero.'
}

/** Why no new trades are being opened. Selling always keeps working. */
export function pausedText(run: PaperRun, terms?: Terms) {
  if (run.halted === 'changed')
    return 'The rules changed after this run began. End it and start a new one.'
  if (run.stopped)
    return 'You stopped new trades and cancelled any waiting. It still sells when a rule says so.'
  if (run.halted === 'silence')
    return `Prices weren’t checked for over ${terms?.silenceHours ?? 2} hours, so new trades are on hold until you resume.`
  if (run.halted === 'drawdown')
    return 'It fell too far from its high, so new trades are on hold until you resume.'
  return 'It reached the daily loss limit. New trades can start again after midnight UTC.'
}
