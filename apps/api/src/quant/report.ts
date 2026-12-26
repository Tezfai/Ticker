import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import type { Trade } from './account.js'
import type { Manifest } from './collect.js'
import { type Controls, runControls, sampleChecks } from './controls.js'
import { bucket, type Series } from './history.js'
import { type Gate, type Integrity, judge, type Verdict } from './judge.js'
import { type Costs, contractFor, costs, plan, universe } from './plan.js'
import {
  basketReturns,
  dailyReturns,
  grow,
  type Performance,
  performance,
  type Replay,
  remember,
  replay,
} from './replay.js'
import { leaks, type Rule, type RuleId, rules } from './rules.js'
import { correlation, mean, sum } from './stats.js'
import {
  type createLedger,
  dataFiles,
  fingerprint,
  frozenInputs,
  type History,
  readJson,
  save,
} from './store.js'
import { runStudy, type Split, type StudyInput, type StudyResult, study } from './study.js'
import { recheck } from './verify.js'

type Ledger = ReturnType<typeof createLedger>

export type Slice = {
  label: string
  from: number
  to: number
  netPct: number
  comparatorPct: number
  trades: number
}
export type CoinResult = { coin: string; name: string; trades: number; net: number; netBp: number }
export type Stress = {
  label: string
  netPct: number
  tStat: number
  maxDrawdownPct: number
  trades: number
}
export type Trace = {
  coin: string
  quantity: number
  signalAt: number
  why: string
  planned: number
  /** When the quote's bucket started and when it was complete enough to trade on. */
  entry: { from: number; at: number; bid: number; ask: number; price: number }
  exit: { decidedAt: number; from: number; at: number; price: number; reason: string }
  move: number
  spread: number
  costs: number
  funding: number
  net: number
  netBp: number
}
export type StrategyReport = {
  id: RuleId
  version: number
  trial: string
  name: string
  summary: string
  card: Rule['card']
  verdict: Verdict
  reason: string
  gates: Gate[]
  result: Performance
  parts: Slice[]
  years: Slice[]
  coins: CoinResult[]
  stress: Stress[]
  /** Weekly: time, account value, and the same coins held with the same average amount. */
  curve: [number, number, number][]
  trace: Trace | null
  /** Net result if the single best trade had never happened. */
  withoutBestPct: number
  refused: Record<string, number>
  integrity: Integrity
}
export type StudyReport = {
  id: string
  version: number
  trial: string
  question: string
  settings: typeof study.settings
  parts: StudyResult[]
  text: string
}
export type Report = {
  run: string
  createdAt: string
  from: number
  to: number
  sealed: { from: number; to: number }
  prints: { data: string; code: string }
  /** An earlier run with the same data and code that produced exactly these numbers. */
  repeats: string | null
  trials: number
  bar: number
  tookMs: number
  replayedHours: number
  coverage: {
    quotes: number
    hours: number
    missingCloses: number
    missingFills: number
    fundingHours: number
    fundingGaps: number
    coins: { coin: string; name: string; lastAt: number | null }[]
  }
  controls: Controls
  strategies: StrategyReport[]
  correlations: { a: RuleId; b: RuleId; value: number }[]
  study: StudyReport
}
export type Exam = {
  reviewer: string
  openedAt: string
  run: string
  prints: Report['prints']
  strategies: { id: RuleId; verdict: Verdict; reason: string; gates: Gate[]; result: Performance }[]
  study: StudyResult
}

/** The files that decide a result. Changing any of them makes an earlier run stale. */
const engine = 'account controls history judge plan replay rules stats study verify'.split(' ')
/** Always hashes the source, so the development server and a build agree about the version. */
export const codePrint = (more: string[] = []) =>
  fingerprint(
    [...engine, ...more]
      .map((name) => readFileSync(new URL(`../../src/quant/${name}.ts`, import.meta.url), 'utf8'))
      .join()
      .replaceAll('\r\n', '\n'),
  )

const cents = (n: number) => Math.round(n * 100) / 100

function cut(label: string, r: Replay, basket: number[], from: number, to: number): Slice {
  const [a, b] = [from, to].map((at) => (at - r.from) / 86400)
  return {
    label,
    from,
    to,
    netPct: (r.daily[b] / r.daily[a] - 1) * 100,
    comparatorPct: (grow(basket.slice(a, b).map((c) => c * r.exposure)) - 1) * 100,
    trades: r.trades.filter((t) => t.closedAt >= from && t.closedAt < to).length,
  }
}

function yearly(r: Replay, basket: number[]) {
  const slices: Slice[] = []
  for (let year = new Date(r.from * 1000).getUTCFullYear(); ; year++) {
    const [first, next] = [year, year + 1].map((y) => Date.UTC(y, 0, 1) / 1000)
    if (first >= r.to) return slices
    slices.push(cut(String(year), r, basket, Math.max(r.from, first), Math.min(r.to, next)))
  }
}

function weekly(r: Replay, basket: number[]) {
  let held = r.daily[0]
  const points: [number, number, number][] = []
  r.daily.forEach((value, i) => {
    if (i) held *= 1 + basket[i - 1] * r.exposure
    if (i % 7 === 0 || i === r.daily.length - 1)
      points.push([r.from + i * 86400, cents(value), cents(held)])
  })
  return points
}

function byCoin(trades: Trade[]): CoinResult[] {
  return universe
    .map(({ symbol, coin, name }) => {
      const mine = trades.filter((t) => t.symbol === symbol)
      return {
        coin,
        name,
        trades: mine.length,
        net: sum(mine.map((t) => t.net)),
        netBp: mine.length ? mean(mine.map((t) => t.netBp)) : 0,
      }
    })
    .sort((a, b) => b.net - a.net)
}

/** Follow one trade from the quotes to the final result. */
export function trace(t: Trade | undefined, all: Series[]): Trace | null {
  const s = all.find((x) => x.symbol === t?.symbol)
  if (!t || !s) return null
  const i = s.fillAt.indexOf(t.openedAt)
  return {
    coin: contractFor(t.symbol)?.coin ?? t.symbol,
    quantity: t.quantity,
    signalAt: t.decidedAt,
    why: t.why,
    planned: t.planned,
    entry: {
      from: t.openedAt - bucket,
      at: t.openedAt,
      bid: s.fillBid[i],
      ask: s.fillAsk[i],
      price: t.entry,
    },
    exit: {
      decidedAt: t.exitDecidedAt,
      from: t.closedAt - bucket,
      at: t.closedAt,
      price: t.exit,
      reason: t.reason,
    },
    move: t.move,
    spread: -t.spread,
    costs: -(t.fees + t.floor),
    funding: t.funding,
    net: t.net,
    netBp: t.netBp,
  }
}

/** Look for future data at every kind of decision: all entries, up to a cap, and random hours. */
function leakTest(rule: Rule, r: Replay, all: Series[]) {
  let found = 0
  let checks = 0
  for (const s of all) {
    const entries = r.trades
      .filter((t) => t.symbol === s.symbol)
      .slice(0, 40)
      .map((t) => (t.decidedAt - s.start) / 3600)
    const picked = [...entries, ...sampleChecks(s.bid.length, 40)]
    checks += picked.length
    found += leaks(rule, s, picked)
  }
  return { leaks: found, checks }
}

const stressTests: { label: string; costs: Costs; delay?: number }[] = [
  { label: 'Exchange costs only', costs: { ...costs, floor: 0 } },
  { label: 'Costs doubled', costs: { ...costs, multiple: 2 } },
  { label: 'Every fill an hour later', costs, delay: 1 },
]

export function scoreStrategy(
  rule: Rule,
  all: Series[],
  from: number,
  to: number,
  trial: string,
  trials: number,
) {
  const known = remember(rule)
  const basket = basketReturns(all, from, to)
  const r = replay(known, all, from, to, costs)
  const result = performance(r, basket)
  const integrity: Integrity = { ...recheck(r, all, costs, result), ...leakTest(rule, r, all) }
  const { verdict, reason, gates, bar } = judge(result, trials, integrity)
  const stress = stressTests.map((test): Stress => {
    const p = performance(replay(known, all, from, to, test.costs, test.delay), basket)
    return {
      label: test.label,
      netPct: p.netPct,
      tStat: p.tStat,
      maxDrawdownPct: p.maxDrawdownPct,
      trades: p.trades,
    }
  })
  const best = r.trades.toSorted((a, b) => b.net - a.net)[0]
  const traced = best && best.net > 0 ? best : r.trades.toSorted((a, b) => a.net - b.net)[0]
  const refused: Record<string, number> = {}
  for (const book of [r.vetoes, r.cancels])
    for (const [key, n] of Object.entries(book)) refused[key] = (refused[key] ?? 0) + n
  const report: StrategyReport = {
    id: rule.id,
    version: rule.version,
    trial,
    name: rule.name,
    summary: rule.summary,
    card: rule.card,
    verdict,
    reason,
    gates,
    result,
    parts:
      from === plan.from && to === plan.exam
        ? [
            cut('First 780 days', r, basket, plan.from, plan.validation),
            cut('Next 260 days', r, basket, plan.validation, plan.exam),
          ]
        : [],
    years: yearly(r, basket),
    coins: byCoin(r.trades),
    stress,
    curve: weekly(r, basket),
    trace: trace(traced, all),
    withoutBestPct: result.netPct - (Math.max(0, best?.net ?? 0) / r.daily[0]) * 100,
    refused,
    integrity,
  }
  return { report, replay: r, bar }
}

const utc = (at: number) =>
  `${new Date(at * 1000).toISOString().slice(0, 16).replace('T', ' ')} UTC`
const date = (at: number) => utc(at).slice(0, 10)
const bp = (n: number | null) => (n === null ? 'n/a' : `${n > 0 ? '+' : ''}${n.toFixed(1)} bp`)
const range = (a: number | null, b: number | null) => `${bp(a)} to ${bp(b)}`
const partNames: Record<Split, string> = {
  development: 'Development',
  validation: 'Validation',
  exam: 'Exam',
}

const outcomes: Record<StudyResult['outcome'], string> = {
  insufficient: 'too few events to judge',
  unresolved: 'the range includes zero, so the direction is unresolved',
  higher: 'higher after unusually high funding',
  lower: 'lower after unusually high funding',
}

/** The six-part report from the research guide, ready to copy. */
export function studyText(
  trial: string,
  parts: StudyResult[],
  prints: Report['prints'],
  next: string,
) {
  const line = (r: StudyResult, text: string) => `- ${partNames[r.split]}: ${text}`
  const cushion = (mean: number | null) =>
    mean !== null && mean > 0 ? `${mean.toFixed(1)} bp` : 'no cushion'
  const { settings: s } = study
  return [
    'STUDY',
    `${trial}, ${study.id} version ${study.version}. Kraken ${study.symbol}, a linear perpetual priced in US dollars.`,
    `${study.question}`,
    ...parts.map((r) => line(r, `${date(r.from)} to ${date(r.to)}`)),
    '',
    'DATA',
    ...parts.map((r) =>
      line(
        r,
        `${r.counts.hours} hourly checks, ${r.counts.missingPairs} without two valid closes, ${r.counts.quietHours} skipped in quiet periods, ${r.counts.drops} qualifying drops, ${r.completed} completed. Excluded: ${
          Object.entries(r.excluded)
            .map(([reason, n]) => `${reason.toLowerCase()} ${n}`)
            .join(', ') || 'none'
        }.`,
      ),
    ),
    '',
    'RESULT',
    ...parts.map((r) =>
      line(
        r,
        `high funding ${r.high.count} events averaging ${bp(r.high.net)}, other ${r.other.count} averaging ${bp(r.other.net)}. Difference ${bp(r.difference)}, 95% range ${range(r.interval.low, r.interval.high)}. Reading: ${outcomes[r.outcome]}.`,
      ),
    ),
    '',
    'CHALLENGE',
    ...parts.map((r) =>
      line(
        r,
        `${r.bands
          .map(
            (b) =>
              `drops of ${b.from}%${b.to ? ` to ${b.to}%` : ' or more'}: high ${b.high.count} at ${bp(b.high.mean)}, other ${b.other.count} at ${bp(b.other.mean)}`,
          )
          .join('; ')}. Without the best trade ${bp(r.withoutBest)}. Fills an hour later ${bp(
          r.laterFills,
        )}. With ${r.otherIntervals
          .map((x) => `${x.blockDays}-day blocks ${range(x.low, x.high)}`)
          .join(', with ')}. Extra cost that erases the average: high ${cushion(
          r.high.net,
        )}, other ${cushion(r.other.net)}.`,
      ),
    ),
    '',
    'AUDIT',
    ...parts.map((r) => {
      const t = r.trace
      if (!t?.entry || !t.exit || !t.bp) return line(r, 'no completed trade to trace.')
      return line(
        r,
        `${r.clockErrors} clock errors. Largest result: ${t.dropPct.toFixed(2)}% drop at ${utc(t.at)}, bought at ${t.entry.price} from the quote covering ${utc(t.entry.from)}, sold at ${t.exit.price} from the quote covering ${utc(t.exit.from)}. Price ${bp(t.bp.move)}, spread ${bp(t.bp.spread)}, fees ${bp(t.bp.fees)}, funding ${bp(t.bp.funding)}, net ${bp(t.bp.net)}.`,
      )
    }),
    `- Replay with: npm run quant -- run. Data ${prints.data}, code ${prints.code}, seed ${s.seed}, ${s.resamples} resamples of ${s.blockDays}-day blocks.`,
    '',
    'HANDOFF',
    next,
  ].join('\n')
}

export const studyInput = (h: History): StudyInput => {
  const [series] = h.all
  return {
    series,
    quotes: h.quotes,
    rates: h.rates.get(series.symbol) ?? [],
    calendar: h.calendar,
  }
}

const reports = (folder: string) => join(folder, 'reports')

export function latestReport(folder: string) {
  const pointer = readJson(join(reports(folder), 'latest.json')) as { run: string } | null
  return pointer
    ? (readJson(join(reports(folder), pointer.run, 'report.json')) as Report | null)
    : null
}
export const examFor = (folder: string, run: string) =>
  readJson(join(reports(folder), run, 'exam.json')) as Exam | null

/** Give each run its own folder, so an earlier result is never overwritten. */
function nextRun(folder: string, now: number) {
  const day = new Date(now).toISOString().slice(0, 10)
  let names: string[] = []
  try {
    names = readdirSync(reports(folder))
  } catch {}
  let n = 1
  while (names.includes(`${day}-${n}`)) n++
  return `${day}-${n}`
}

/** What must match for two runs to count as the same result. */
const essence = (r: Pick<Report, 'strategies' | 'study' | 'correlations'>) =>
  fingerprint(JSON.stringify([r.strategies, r.study, r.correlations]))

/**
 * Register every trial, then score all of them once on the practice period. The order matters:
 * the ledger holds the frozen inputs before any result exists.
 */
export function runResearch(options: {
  folder: string
  history: History
  ledger: Ledger
  clock?: () => number
  say?: (line: string) => void
  controls?: () => Controls
}) {
  const { folder, history, ledger, clock = Date.now, say = () => {} } = options
  const started = clock()
  const prints = { data: history.print, code: codePrint() }
  const trialOf = new Map<string, string>()
  for (const rule of rules)
    trialOf.set(
      rule.id,
      ledger.register(
        'strategy',
        rule.id,
        rule.version,
        frozenInputs(rule.id, rule.version, rule.settings),
      ),
    )
  const studyTrial = ledger.register(
    'study',
    study.id,
    study.version,
    frozenInputs(study.id, study.version, study.settings),
  )
  const trials = ledger.trials()
  say(`${trials} trials registered`)

  const run = nextRun(folder, started)
  const previous = latestReport(folder)
  const controls = (options.controls ?? runControls)()
  say('Controls finished')

  const { all } = history
  const scored = rules.map((rule) => {
    const result = scoreStrategy(
      rule,
      all,
      plan.from,
      plan.exam,
      trialOf.get(rule.id) ?? '',
      trials,
    )
    say(`${rule.name}: ${result.report.verdict}`)
    return result
  })
  const parts = (['development', 'validation'] as const).map((split) =>
    runStudy(studyInput(history), split),
  )
  say('Study finished')

  const manifest = readJson(dataFiles(folder).manifest) as Manifest | null
  const total = (key: 'records' | 'hours' | 'missingCloses' | 'missingFills') =>
    sum(manifest?.contracts.map((c) => c[key]) ?? [])
  const report: Report = {
    run,
    createdAt: new Date(started).toISOString(),
    from: plan.from,
    to: plan.exam,
    sealed: { from: plan.exam, to: plan.to },
    prints,
    repeats: null,
    trials,
    bar: scored[0].bar,
    tookMs: 0,
    // Each strategy is replayed once for its result and once for each stress test.
    replayedHours:
      ((plan.exam - plan.from) / 3600) * all.length * rules.length * (1 + stressTests.length),
    coverage: {
      quotes: total('records'),
      hours: total('hours'),
      missingCloses: total('missingCloses'),
      missingFills: total('missingFills'),
      fundingHours: sum(manifest?.contracts.map((c) => c.fundingHours) ?? []),
      fundingGaps: sum(manifest?.contracts.map((c) => c.fundingGaps) ?? []),
      coins: universe.map((c) => ({
        coin: c.coin,
        name: c.name,
        lastAt: manifest?.contracts.find((x) => x.symbol === c.symbol)?.lastAt ?? null,
      })),
    },
    controls,
    strategies: scored.map((x) => x.report),
    correlations: scored.flatMap((x, i) =>
      scored.slice(i + 1).map((y) => ({
        a: x.report.id,
        b: y.report.id,
        value: correlation(dailyReturns(x.replay.daily), dailyReturns(y.replay.daily)),
      })),
    ),
    study: {
      id: study.id,
      version: study.version,
      trial: studyTrial,
      question: study.question,
      settings: study.settings,
      parts,
      text: studyText(
        studyTrial,
        parts,
        prints,
        `Only the practice periods have been scored. The last fifth, ${date(plan.exam)} to ${date(plan.to)}, is still sealed. An independent reviewer may open it once.`,
      ),
    },
  }
  // Round-trip through JSON so the comparison sees exactly what was saved.
  const same =
    previous?.prints.data === prints.data &&
    previous.prints.code === prints.code &&
    essence(previous) === essence(JSON.parse(JSON.stringify(report)))
  if (same) report.repeats = previous.repeats ?? previous.run
  report.tookMs = clock() - started

  const target = join(reports(folder), run)
  for (const x of scored)
    save(
      join(target, `${x.report.id}.json.gz`),
      gzipSync(JSON.stringify({ daily: x.replay.daily, trades: x.replay.trades })),
    )
  save(join(target, 'report.json'), `${JSON.stringify(report)}\n`)
  for (const x of report.strategies)
    ledger.append({
      event: 'scored',
      trial: x.trial,
      run,
      split: 'practice',
      ...prints,
      verdict: x.verdict,
      reason: x.reason,
      trades: x.result.trades,
      netPct: x.result.netPct,
      tStat: x.result.tStat,
    })
  for (const r of parts)
    ledger.append({
      event: 'scored',
      trial: studyTrial,
      run,
      split: r.split,
      ...prints,
      outcome: r.outcome,
      high: r.high.count,
      other: r.other.count,
      differenceBp: r.difference,
    })
  save(join(reports(folder), 'latest.json'), `${JSON.stringify({ run })}\n`)
  return report
}

/**
 * The one look at the sealed period, for a reviewer who did not write the rules. It uses the
 * reviewer's own download, must first reproduce the practice results from it, and is recorded
 * before anything is scored so that a failed attempt still counts as opened.
 */
export function runExam(options: {
  folder: string
  history: History
  ledger: Ledger
  reviewer: string
  clock?: () => number
}) {
  const { folder, history, ledger, clock = Date.now } = options
  const reviewer = options.reviewer.trim()
  if (!reviewer) throw new Error('Name the independent reviewer with --reviewer.')
  const practice = latestReport(folder)
  if (!practice) throw new Error('Run the practice period first.')
  if (ledger.read().some((e) => e.event === 'exam'))
    throw new Error('The sealed period was already opened. Another exam needs new dates.')
  const prints = { data: history.print, code: codePrint() }
  if (practice.prints.code !== prints.code)
    throw new Error('The code changed after the practice run. Run practice again first.')

  const { all } = history
  const basket = basketReturns(all, plan.from, plan.exam)
  for (const known of practice.strategies) {
    const rule = rules.find((r) => r.id === known.id)
    if (!rule) throw new Error(`Unknown rule ${known.id}`)
    const again = performance(replay(rule, all, plan.from, plan.exam, costs), basket)
    const gap = Math.abs(again.netPct - known.result.netPct)
    if (again.trades !== known.result.trades || gap > 0.01)
      throw new Error(`${known.name} did not reproduce, so the sealed period stays closed.`)
  }

  const openedAt = new Date(clock()).toISOString()
  ledger.append({ event: 'exam', reviewer, run: practice.run, ...prints })
  const exam: Exam = {
    reviewer,
    openedAt,
    run: practice.run,
    prints,
    strategies: practice.strategies
      .filter((x) => x.verdict === 'blocked')
      .flatMap((x) => {
        const rule = rules.find((r) => r.id === x.id)
        if (!rule) return []
        const { report } = scoreStrategy(rule, all, plan.exam, plan.to, x.trial, practice.trials)
        const passed = report.verdict !== 'rejected'
        return [
          {
            id: x.id,
            verdict: passed ? ('accepted' as const) : ('rejected' as const),
            reason: passed ? 'It passed every check in practice and in the exam.' : report.reason,
            gates: report.gates,
            result: report.result,
          },
        ]
      }),
    study: runStudy(studyInput(history), 'exam'),
  }
  save(join(reports(folder), practice.run, 'exam.json'), `${JSON.stringify(exam)}\n`)
  for (const x of exam.strategies)
    ledger.append({
      event: 'scored',
      trial: practice.strategies.find((p) => p.id === x.id)?.trial,
      run: practice.run,
      split: 'exam',
      reviewer,
      ...prints,
      verdict: x.verdict,
      reason: x.reason,
      trades: x.result.trades,
      netPct: x.result.netPct,
      tStat: x.result.tStat,
    })
  ledger.append({
    event: 'scored',
    trial: practice.study.trial,
    run: practice.run,
    split: 'exam',
    reviewer,
    ...prints,
    outcome: exam.study.outcome,
    high: exam.study.high.count,
    other: exam.study.other.count,
    differenceBp: exam.study.difference,
  })
  return exam
}
