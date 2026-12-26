import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { parseResearch } from '../../mobile/src/quant.ts'
import { inventedMarkets, runControls } from '../src/quant/controls.js'
import { mid, type Quote, type Rate, timeAt } from '../src/quant/history.js'
import { createQuant } from '../src/quant/index.js'
import { hour, plan } from '../src/quant/plan.js'
import { examFor, latestReport, runExam, runResearch } from '../src/quant/report.js'
import { rules } from '../src/quant/rules.js'
import {
  createLedger,
  frozenInputs,
  type History,
  loadTable,
  saveTable,
} from '../src/quant/store.js'
import { study } from '../src/quant/study.js'

const folder = mkdtempSync(join(tmpdir(), 'quant-test-'))
after(() => rmSync(folder, { recursive: true, force: true }))

/** Four invented markets shaped like saved history, with a rebound planted for one rule to find. */
function inventedHistory(days: number, planted: number, print: string): History {
  const all = inventedMarkets(21, days, planted).slice(0, 4)
  const [bitcoin] = all
  const rates: Rate[] = []
  for (let k = -100 * 24; k < days * 24; k++) {
    const relative = k >= 0 ? bitcoin.rate[k] : ((k % 7) - 3) * 1e-6
    rates.push({ at: plan.from + k * hour, relative, absolute: relative * 100 })
  }
  // Two quotes an hour are enough for the study to enter and leave.
  const quotes = Array.from(bitcoin.bid, (_, i): Quote[] => {
    const price = mid(bitcoin, i)
    const quote = { bid: price * 0.9999, ask: price * 1.0001, buy: price * 1.0002 }
    return [300, 600].map((later) => ({
      ...quote,
      at: timeAt(bitcoin, i) + later,
      sell: price * 0.9998,
      fresh: true,
    }))
  }).flat()
  return {
    all,
    rates: new Map([[bitcoin.symbol, rates]]),
    calendar: new Set(rates.map((r) => r.at)),
    quotes,
    print,
  }
}

const practiceDays = (plan.exam - plan.from) / 86400
const examDays = (plan.to - plan.from) / 86400
const whole = inventedHistory(examDays, 0.02, 'whole')
const practice: History = {
  ...whole,
  all: whole.all.map((s) => {
    const n = practiceDays * 24 + 1
    const part = { ...s }
    for (const key of [
      'bid',
      'ask',
      'fillAt',
      'fillBid',
      'fillAsk',
      'buy',
      'sell',
      'funding',
      'rate',
    ] as const)
      part[key] = s[key].slice(0, n)
    return part
  }),
  print: 'practice',
}
const ledger = createLedger(folder, () => Date.parse('2026-12-25T12:00:00Z'))
const clock = () => Date.parse('2026-12-25T12:00:00Z')
const score = () =>
  runResearch({ folder, history: practice, ledger, clock, controls: () => runControls(1, 60) })

test('every trial is registered with its frozen inputs before the first score', () => {
  const report = score()
  const events = ledger.read()
  const first = events.findIndex((e) => e.event === 'scored')
  assert.deepEqual(
    events.slice(0, first).map((e) => [e.event, e.trial, e.id]),
    [
      ['registered', 'T01', 'breakout'],
      ['registered', 'T02', 'rebound'],
      ['registered', 'T03', 'shorts'],
      ['registered', 'T04', 'btc-funding'],
    ],
  )
  assert.equal(report.trials, 4)
  assert.equal(report.bar, 3)
  assert.equal(events.filter((e) => e.event === 'scored').length, 5)
  assert.equal(report.repeats, null)
})

test('passing practice only makes a rule wait, and invented noise is rejected with a reason', () => {
  const report = latestReport(folder)
  assert.ok(report)
  const [breakout, rebound, shorts] = report.strategies
  assert.equal(rebound.verdict, 'blocked')
  assert.match(rebound.reason, /independent reviewer/)
  assert.equal(breakout.verdict, 'rejected')
  assert.equal(shorts.verdict, 'rejected')
  for (const s of report.strategies) {
    assert.equal(s.integrity.leaks, 0)
    assert.deepEqual(s.integrity.problems, [])
    assert.ok(s.integrity.mismatchPct < 1e-6)
    assert.equal(s.curve[0][1], 10000)
    assert.ok(Math.abs(s.curve.at(-1)?.[1] - 100 * (100 + s.result.netPct)) < 0.02)
    // Parts, years and coins must add back up to the whole.
    const grown = (parts: { netPct: number }[]) =>
      (parts.reduce((n, p) => n * (1 + p.netPct / 100), 1) - 1) * 100
    assert.ok(Math.abs(grown(s.years) - s.result.netPct) < 1e-6)
    assert.ok(Math.abs(grown(s.parts) - s.result.netPct) < 1e-6)
    const net = s.coins.reduce((n, c) => n + c.net, 0)
    assert.ok(Math.abs(net - s.result.dollars.net) < 1e-6)
    assert.equal(
      s.coins.reduce((n, c) => n + c.trades, 0),
      s.result.trades,
    )
  }
  const doubled = rebound.stress.find((x) => x.label === 'Costs doubled')
  assert.ok(doubled && doubled.netPct < rebound.result.netPct)
  const { trace } = rebound
  assert.ok(trace)
  assert.ok(trace.entry.from > trace.signalAt)
  assert.ok(trace.exit.from > trace.exit.decidedAt)
  const parts = trace.move + trace.spread + trace.costs + trace.funding
  assert.ok(Math.abs(parts - trace.net) < 1e-6)
})

test('an exact rerun gets its own run, keeps its trials and reports the match', () => {
  const again = score()
  assert.equal(again.run, '2026-12-25-2')
  assert.equal(again.repeats, '2026-12-25-1')
  assert.equal(again.trials, 4)
  assert.equal(ledger.read().filter((e) => e.event === 'registered').length, 4)
  const text = readFileSync(join(folder, 'reports', 'trials.jsonl'), 'utf8')
  assert.equal(text.split('\n').filter(Boolean).length, 14)
})

test('changing any frozen input creates a new trial that points at its parent', () => {
  const other = createLedger(mkdtempSync(join(folder, 'ledger-')))
  const [rule] = rules
  const first = other.register('strategy', rule.id, 1, frozenInputs(rule.id, 1, rule.settings))
  const same = other.register('strategy', rule.id, 1, frozenInputs(rule.id, 1, rule.settings))
  const changed = { ...rule.settings, highHours: 169 }
  const next = other.register('strategy', rule.id, 2, frozenInputs(rule.id, 2, changed))
  assert.deepEqual([first, same, next], ['T01', 'T01', 'T02'])
  assert.equal(other.read().at(-1)?.parent, 'T01')
  assert.equal(other.trials(), 2)
})

test('the study report covers all six parts and never claims the sealed period was read', () => {
  const text = latestReport(folder)?.study.text ?? ''
  for (const part of ['STUDY', 'DATA', 'RESULT', 'CHALLENGE', 'AUDIT', 'HANDOFF'])
    assert.ok(text.includes(`${part}\n`), part)
  assert.match(text, /is still sealed/)
  assert.doesNotMatch(text, /NaN|undefined|null/)
  assert.equal(latestReport(folder)?.study.parts.length, 2)
})

/** Exactly what the phone receives and how it reads it. */
const onPhone = () => parseResearch(JSON.parse(JSON.stringify(createQuant({ folder }).research())))

test('the app can read a real report, before and after the exam', () => {
  const seen = onPhone()
  assert.equal(seen?.current, true)
  assert.equal(seen?.exam, null)
  assert.deepEqual(
    seen?.report.strategies.map((s) => [s.id, s.verdict]),
    [
      ['breakout', 'rejected'],
      ['rebound', 'blocked'],
      ['shorts', 'rejected'],
    ],
  )
  assert.equal(seen?.report.study.parts.length, 2)
  assert.equal(seen?.ledger.length, 4)
  assert.equal(seen?.terms.orderUsd, 1000)
})

test('the exam opens once, only for a named reviewer who reproduced practice', () => {
  assert.throws(
    () => runExam({ folder, history: whole, ledger, reviewer: '  ', clock }),
    /Name the independent reviewer/,
  )
  const altered: History = { ...whole, all: inventedMarkets(22, examDays, 0.02) }
  assert.throws(
    () => runExam({ folder, history: altered, ledger, reviewer: 'Reviewer', clock }),
    /did not reproduce/,
  )
  assert.equal(
    ledger.read().some((e) => e.event === 'exam'),
    false,
    'a failed reproduction leaves the exam unopened',
  )
  const exam = runExam({ folder, history: whole, ledger, reviewer: 'Reviewer', clock })
  assert.deepEqual(
    exam.strategies.map((s) => [s.id, s.verdict]),
    [['rebound', 'accepted']],
    'rules that failed practice are never scored on the exam',
  )
  assert.equal(exam.study.split, 'exam')
  assert.equal(examFor(folder, exam.run)?.reviewer, 'Reviewer')
  const seen = onPhone()
  assert.equal(seen?.exam?.reviewer, 'Reviewer')
  assert.equal(seen?.report.strategies[1].verdict, 'accepted')
  assert.ok(seen?.report.strategies[1].exam)
  assert.equal(seen?.report.strategies[0].exam, null)
  assert.throws(
    () => runExam({ folder, history: whole, ledger, reviewer: 'Another', clock }),
    /already opened/,
  )
})

test('tables survive a save, keep gaps as gaps and refuse damage', () => {
  const file = join(folder, 'table.csv.gz')
  const print = saveTable(
    file,
    ['a', 'b'],
    [
      [1, 0.1 + 0.2],
      [2, Number.NaN],
    ],
  )
  const table = loadTable(file)
  assert.equal(table.print, print)
  assert.equal(table.rows[0][1], 0.1 + 0.2)
  assert.ok(Number.isNaN(table.rows[1][1]))
  saveTable(file, ['a', 'b'], [[1]])
  assert.throws(() => loadTable(file), /Damaged table/)
  assert.equal(study.settings.seed, 20261225)
})
