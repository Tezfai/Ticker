import { type Idea, keyOf, postLab, readIdea } from './flex'
import {
  capital,
  curve,
  flag,
  list,
  localTime,
  maybe,
  num,
  one,
  type Read,
  shape,
  text,
} from './quant'

// What the app knows about the research agents and the strategies followed on live prices.
// Everything here arrives from the API and is checked before a screen sees it.

const draft = shape({ name: text, strategy: readIdea, assumed: list(text), left: list(text) })
export type Written = ReturnType<typeof draft>

const check = shape({ label: text, need: text, got: text, passed: flag, doubt: text })
const proposal = shape({
  trial: text,
  strategy: readIdea,
  name: text,
  claim: text,
  why: shape({ other: text, recur: text, persist: text }),
  wrongIf: text,
  verdict: maybe(one('passed', 'rejected', 'blocked')),
  reason: text,
  ideas: maybe(num),
  result: maybe(shape({ netPct: num, holdPct: num, worstFallPct: num, trades: num, days: num })),
  checks: list(check),
  doubts: list(text),
})
export type Proposal = ReturnType<typeof proposal>

const round = shape({
  id: text,
  at: text,
  topic: text,
  working: flag,
  proposed: maybe(num),
  repeated: num,
  unusable: num,
  skeptic: flag,
  problem: maybe(text),
  proposals: list(proposal),
})
export type Round = ReturnType<typeof round>

export const parseDesk = shape({
  ready: flag,
  prices: flag,
  allowance: shape({ left: num, limit: num }),
  trials: num,
  now: maybe(shape({ stage: one('researching', 'testing', 'doubting'), done: num, of: num })),
  runs: list(round),
})
export type Desk = ReturnType<typeof parseDesk>

const spot = shape({ coin: text, openedAt: num, entry: num, price: num, netPct: num })
const sold = shape({
  coin: text,
  openedAt: num,
  closedAt: num,
  entry: num,
  exit: num,
  net: num,
  netPct: num,
  reason: text,
})
const followed = shape({
  id: text,
  name: text,
  strategy: readIdea,
  from: num,
  to: num,
  days: num,
  /** The length it began with. */
  firstDays: num,
  catchingUp: flag,
  gone: list(text),
  start: num,
  status: one('waiting', 'running', 'finished', 'stopped'),
  nextAt: maybe(num),
  trouble: maybe(text),
  evidence: shape({
    netPct: num,
    holdPct: num,
    worstFallPct: num,
    winPct: maybe(num),
    trades: num,
    days: num,
    passed: num,
    checks: num,
  }),
  result: maybe(
    shape({
      checkedAt: num,
      value: num,
      netPct: num,
      holdPct: num,
      wins: num,
      trades: num,
      costs: num,
      open: list(spot),
      closed: list(sold),
      curve,
    }),
  ),
  review: maybe(shape({ at: text, saw: text, change: text, strategy: maybe(readIdea) })),
})
export type Followed = ReturnType<typeof followed>
export const parseFollow = shape({
  runs: list(followed),
  most: num,
  /** The lengths a run can have, shortest first. */
  days: list(num),
  coach: flag,
})
export type Following = ReturnType<typeof parseFollow>

const send =
  <T>(path: string, parse: Read<T>) =>
  (origin: string | undefined, body: object, signal?: AbortSignal) =>
    postLab(origin, path, body, parse, signal)
export const sendDraft = send('draft', draft)
export const sendAgents = send('agents', parseDesk)
export const sendFollow = send('follow', parseFollow)
export const sendCoach = send('coach', parseFollow)

const passedOf = (p: Proposal) => p.checks.filter((c) => c.passed).length

/** The three steps of a run, with the one that is happening now. */
export const stages = [
  { key: 'researching', title: 'Researcher', text: 'Looks for ideas with a reason behind them' },
  { key: 'testing', title: 'Tests', text: 'Code replays past prices for each idea' },
  { key: 'doubting', title: 'Skeptic', text: 'Looks for reasons a result is just luck' },
] as const

/** What came out of a run, in one line, then the most useful detail. */
export function brief(r: Round): { title: string; text: string } {
  if (r.problem) return { title: 'This run didn’t finish.', text: r.problem }
  const all = r.proposals
  if (!all.length)
    return r.repeated
      ? {
          title: 'Nothing new this time.',
          text: 'Every idea had been tested before. Another topic may help.',
        }
      : r.unusable
        ? {
            title: 'Its ideas couldn’t be tested.',
            text: 'They needed something the test can’t do. Another topic may help.',
          }
        : { title: 'No idea was worth testing.', text: 'Another topic may help.' }
  const good = all.filter((p) => p.verdict === 'passed')
  if (good.length)
    return {
      title:
        good.length === all.length && all.length === 1
          ? 'The idea passed every check.'
          : `${good.length} of ${all.length} ideas passed every check.`,
      text: 'That is rare, and it still only describes the past. Read the doubts first.',
    }
  const [best] = all
    .filter((p) => p.checks.length)
    .sort((a, b) => passedOf(b) - passedOf(a) || (b.result?.netPct ?? 0) - (a.result?.netPct ?? 0))
  return {
    title: all.length === 1 ? 'The idea didn’t pass.' : `None of the ${all.length} ideas passed.`,
    text: best
      ? `${best.name} ${all.length === 1 ? 'passed' : 'came closest with'} ${passedOf(best)} of ${best.checks.length} checks. ${best.reason}`
      : (all[0].reason ?? ''),
  }
}

export const verdictText = (p: Proposal) =>
  p.verdict === null
    ? 'Waiting for its test'
    : p.verdict === 'blocked'
      ? 'Couldn’t be tested'
      : p.checks.length
        ? `${passedOf(p)} of ${p.checks.length} checks`
        : 'Never bought'

/** Where a followed strategy stands right now. */
export function followText(r: Followed) {
  // Local times end in "p.m." for some readers, so no full stop follows them.
  if (r.catchingUp) return 'Catching up with the prices it missed. This can take a minute.'
  if (r.status === 'waiting')
    return `Starts ${localTime(r.from)}${r.nextAt ? ` · first result about ${localTime(r.nextAt)}` : ''}`
  if (!r.result && r.to <= r.from)
    return 'You stopped it before its first hour, so it has no result.'
  if (!r.result) return 'Its result isn’t ready yet'
  if (r.status === 'running')
    return `Prices up to ${localTime(r.result.checkedAt)} · ends ${localTime(r.to)}`
  return `${r.status === 'stopped' ? 'You stopped it' : 'Ended'} ${localTime(r.to)}`
}

/** The test asks for the same number of trades before it calls a result judged. */
export const enoughTrades = 100
/** Long enough to meet more than one kind of market. A rule of thumb, not a promise. */
export const enoughDays = 90

type Pace = { trades: number; days: number }
/** Days until there is enough to judge, if it keeps trading as it did in the test. */
const daysNeeded = (p: Pace) =>
  Math.max(enoughDays, p.trades ? (enoughTrades / p.trades) * p.days : Number.POSITIVE_INFINITY)

/** The shortest length that should be enough to judge, or the longest there is. */
export const bestLength = (lengths: number[], p: Pace) =>
  lengths.find((d) => d >= daysNeeded(p)) ?? lengths[lengths.length - 1]

export const lengthName = (days: number) => (days === 365 ? '1 year' : `${days} days`)

/** What to expect of a length before starting, going by the test. */
export function lengthText(lengths: number[], days: number, p: Pace) {
  const n = Math.round((p.trades / p.days) * days)
  const trades = `Expect about ${n} ${n === 1 ? 'trade' : 'trades'}, going by the test.`
  if (days >= daysNeeded(p)) return `${trades} That should be enough to judge it.`
  const best = bestLength(lengths, p)
  if (best < daysNeeded(p))
    return `${trades} It trades too rarely to be judged even in ${lengthName(best)}, so take the live result as a hint.`
  const why = days < enoughDays ? 'too short' : 'too few'
  return `${trades} That is ${why} to judge it. ${lengthName(best)} should be enough.`
}

const more = (n: number, what: string) => `${n} more ${what}${n === 1 ? '' : 's'}`

/** How much of the evidence a run needs is in, and what that means for the reader. */
export function progressOf(r: Followed) {
  const days = Math.max(0, ((r.result?.checkedAt ?? r.from) - r.from) / 86400)
  const trades = r.result?.trades ?? 0
  const over = isOver(r)
  const ready = days >= enoughDays && trades >= enoughTrades
  const missing = [
    trades < enoughTrades ? more(enoughTrades - trades, 'finished trade') : '',
    days < enoughDays ? more(Math.ceil(enoughDays - days), 'day') : '',
  ].filter(Boolean)
  return {
    ready,
    days: Math.floor(days),
    trades,
    title: ready ? 'Enough to judge' : over ? 'Too little to judge' : 'Too early to judge',
    text: ready
      ? 'Now compare it with just holding, and with what its test did.'
      : over
        ? 'It ended before there was enough evidence. Read the result as a hint, good or bad.'
        : `It needs ${missing.join(' and ')}. Until then, a profit or a loss can easily be luck.`,
  }
}

/** Whether this run follows exactly this strategy. Runs have no year and lack removed coins. */
export const isSame = (r: Followed, x: Idea) =>
  keyOf({ ...r.strategy, year: null }) ===
  keyOf({ ...x, year: null, coins: x.coins.filter((c) => !r.gone.includes(c)) })

/** One or two words for a list or a card. */
export const stateOf = (r: Followed) =>
  r.catchingUp && !r.result ? 'Catching up' : statusText[r.status]

export const isOver = (r: Followed) => r.status === 'finished' || r.status === 'stopped'

/** Whether live trades look like the test's, in plain words, once there is enough to say so. */
export function compareText(r: Followed) {
  const { evidence: e, result } = r
  const monthly = (e.trades / e.days) * 30
  const expected = monthly * (((result?.checkedAt ?? r.from) - r.from) / 86400 / 30)
  const each = Math.round(monthly)
  const pace =
    monthly < 1
      ? `one trade every ${Math.round(30 / monthly)} days`
      : `${each} ${each === 1 ? 'trade' : 'trades'} a month`
  const rate = `In the test it made about ${pace}`
  if (!result || expected < 3)
    return isOver(r)
      ? `${rate}, so this run was too short to compare the two.`
      : `${rate}, so it needs more time before the two can be compared.`
  const n = result.trades + result.open.length
  const now =
    n > expected * 1.7
      ? 'more often than'
      : n < expected / 1.7
        ? 'less often than'
        : 'about as often as'
  return `${rate}. It is now trading ${now} that.`
}

export const statusText: Record<Followed['status'], string> = {
  waiting: 'Starting',
  running: 'Following',
  finished: 'Finished',
  stopped: 'Stopped',
}

export const sentence = (words: string) => (words ? capital(words).replace(/[.!?]?$/, '.') : '')
