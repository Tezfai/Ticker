import assert from 'node:assert/strict'
import test from 'node:test'
import {
  count,
  doubts,
  exact,
  headline,
  holdTime,
  PaperRefused,
  type PaperRun,
  pairOf,
  parsePaper,
  parseResearch,
  pausedText,
  pct,
  type Research,
  runOf,
  type Strategy,
  type StudyPart,
  sendPaper,
  strongest,
  studyOutcome,
  studyReason,
  usd,
  utcTime,
} from '../src/quant'

const from = Date.parse('2023-06-01T00:00:00Z') / 1000
const day = 86400

// Every result in this file is invented.

function strategy(change: Partial<Strategy> = {}): Strategy {
  return {
    id: 'breakout',
    trial: 'T01',
    name: 'Breakout',
    summary: 'Buys highs.',
    card: {
      claim: 'a',
      otherSide: 'b',
      recurs: 'c',
      persists: 'd',
      alternative: 'e',
      falsifier: 'f',
      source: null,
    },
    verdict: 'rejected',
    reason: 'It could be luck.',
    gates: [
      { label: 'Sound', need: 'x', got: 'y', passed: true },
      { label: 'Skill', need: 'x', got: 'y', passed: false },
    ],
    result: {
      days: 1040,
      netPct: 24,
      annualPct: 8,
      sharpe: 0.9,
      maxDrawdownPct: 14,
      worstMonth: { month: '2023-10', pct: -5 },
      trades: 300,
      stillOpen: 0,
      winPct: 40,
      medianHoldHours: 50,
      exposurePct: 12,
      dollars: { move: 3400, spread: -200, fees: -300, floor: -100, funding: -400, net: 2400 },
      comparatorPct: 15,
      excessAnnualPct: 3,
      excessRangePct: [-6, 12],
      tStat: 0.8,
    },
    parts: [
      {
        label: 'First 780 days',
        from,
        to: from + 780 * day,
        netPct: 30,
        comparatorPct: 18,
        trades: 220,
      },
      {
        label: 'Next 260 days',
        from: from + 780 * day,
        to: from + 1040 * day,
        netPct: -4.6,
        comparatorPct: -3,
        trades: 80,
      },
    ],
    years: [],
    coins: [{ coin: 'SOL', name: 'Solana', trades: 30, net: 900 }],
    stress: [{ label: 'Costs doubled', netPct: 20, maxDrawdownPct: 15, trades: 300 }],
    curve: [
      [from, 10000, 10000],
      [from + 1040 * day, 12400, 11500],
    ],
    trace: {
      coin: 'SOL',
      quantity: 50,
      signalAt: from,
      why: 'New high.',
      planned: 20,
      entry: { at: from + 600, price: 20 },
      exit: { at: from + 30 * day, price: 38, reason: '3-day low' },
      move: 900,
      spread: -1,
      costs: -2,
      funding: -7,
      net: 890,
    },
    withoutBestPct: 15,
    integrity: { leaks: 0, checks: 766 },
    exam: null,
    ...change,
  }
}

const part = (split: 'development' | 'validation', change: Partial<StudyPart> = {}): StudyPart => ({
  split,
  from: split === 'development' ? from : from + 780 * day,
  to: split === 'development' ? from + 780 * day : from + 1040 * day,
  high: { count: 12, net: 10 },
  other: { count: 50, net: 30 },
  difference: -20,
  interval: { low: null, high: null },
  outcome: 'insufficient',
  ...change,
})

const research = (): Research => ({
  terms: {
    equity: 10000,
    orderUsd: 1000,
    coins: 5,
    lossPct: 0.5,
    dailyLossPct: 2,
    haltPct: 15,
    silenceHours: 2,
    feePct: 0.05,
    floorPct: 0.1,
  },
  report: {
    createdAt: '2026-12-25T21:11:00.000Z',
    from,
    to: from + 1040 * day,
    sealed: { from: from + 1040 * day, to: from + 1300 * day },
    prints: { data: 'aa', code: 'bb' },
    trials: 4,
    bar: 3,
    tookMs: 7100,
    replayedHours: 2995200,
    coverage: {
      quotes: 1,
      hours: 1,
      missingCloses: 0,
      fundingHours: 1,
      fundingGaps: 0,
      coins: [{ coin: 'BTC', name: 'Bitcoin', lastAt: null }],
    },
    controls: {
      noise: { runs: 36, passed: 0 },
      planted: { expectedBp: 180, measuredBp: 181, trades: 479, found: true },
      cheater: { caught: 83 },
    },
    strategies: [strategy()],
    study: {
      id: 'btc-funding',
      trial: 'T04',
      question: 'Does it rebound?',
      settings: { minimumEvents: 20 },
      parts: [part('development'), part('validation')],
      text: 'STUDY',
    },
  },
  current: true,
  exam: null,
  ledger: [
    {
      trial: 'T01',
      id: 'breakout',
      version: 1,
      at: '2026-12-25T20:00:00.000Z',
      runs: 1,
      result: 'rejected',
    },
  ],
  notes: [{ at: '2026-12-25T19:00:00.000Z', text: 'A disclosure.' }],
})

const running = {
  status: 'running',
  rule: 'breakout',
  name: 'Breakout',
  evidence: { verdict: 'rejected', reason: 'Luck.', tradesPerMonth: 9, maxDrawdownPct: 14 },
  startedAt: from,
  expiresAt: from + 30 * day,
  days: 30,
  coins: ['BTC'],
  blocked: null,
  halted: null,
  stopped: false,
  start: 10000,
  equity: 10100,
  valuedAt: from + 7300,
  netPct: 1,
  comparatorPct: 0.4,
  drawdownPct: 0,
  investedPct: 10,
  riskUsd: 50,
  checks: 2,
  missed: 0,
  nextCheckAt: from + 10890,
  trouble: null,
  positions: [],
  waiting: [],
  watchedAt: from + 7200,
  watch: [{ coin: 'BTC', price: 50000, text: '2.0% below its 7-day high' }],
  totals: { trades: 0, wins: 0, net: 0, costs: 0, funding: 0, overPlan: 0 },
  trades: [],
  curve: [
    [from + 3600, 10000, 10000],
    [from + 7300, 10100, 10040],
  ],
  activity: [{ at: from, text: 'Started.' }],
}

test('numbers keep their sign and cents, and never show a signed zero', () => {
  assert.deepEqual(
    [24.84, -4.64, 0.04, -0.04].map((n) => pct(n)),
    ['+24.8%', '−4.6%', '0.0%', '0.0%'],
  )
  assert.equal(pct(-0.196, 2), '−0.20%')
  assert.equal(usd(10000), '$10,000')
  assert.equal(usd(-0.2), '$0')
  assert.equal(usd(1234.4, { signed: true }), '+$1,234')
  assert.equal(usd(-4.4, { signed: true, cents: true }), '−$4.40')
  assert.equal(count(0.0108), '0.0108')
  assert.equal(count(1797), '1,797')
  assert.deepEqual([98562.9645, 3295.3, 1.4, 0.534015].map(exact), [
    '$98,562.96',
    '$3,295.30',
    '$1.40',
    '$0.534015',
  ])
  assert.equal(holdTime(4), '4 hours')
  assert.equal(holdTime(88), '3.7 days')
  assert.deepEqual([0.6, 47, 47.8, 168, 4200].map(holdTime), [
    '1 hour',
    '47 hours',
    '2 days',
    '7 days',
    '175 days',
  ])
  assert.equal(utcTime(from + 600), 'Jun 1, 2023, 00:10 UTC')
})

test('a missing lab is empty, and one wrong field rejects the whole answer', () => {
  assert.equal(parseResearch({ report: null }), null)
  const good = JSON.parse(JSON.stringify(research()))
  assert.deepEqual(parseResearch(good), research())
  const altered = (path: string, value: unknown) => {
    const copy = JSON.parse(JSON.stringify(research()))
    const keys = path.split('.')
    const last = keys.pop() ?? ''
    keys.reduce((part, key) => part[key], copy)[last] = value
    return copy
  }
  for (const [path, value] of [
    ['report.strategies.0.result.netPct', '24'],
    ['report.strategies.0.result.netPct', null],
    ['report.strategies.0.verdict', 'winner'],
    ['report.strategies.0.curve.1', [from, 10000]],
    ['terms.orderUsd', undefined],
    ['current', 'yes'],
    ['ledger', {}],
  ] as const)
    assert.throws(() => parseResearch(altered(path, value)), /Invalid Quant Lab data/, path)
  assert.throws(() => parseResearch(null), /Invalid/)
  assert.throws(() => parseResearch([]), /Invalid/)
  // A score that could not be measured arrives as null and must stay unknown.
  good.report.strategies[0].result.tStat = null
  good.report.strategies[0].result.excessRangePct = [null, null]
  const unknown = parseResearch(good)?.report.strategies[0].result
  assert.equal(unknown?.tStat, null)
  assert.equal(unknown?.excessRangePct, null)
})

test('the lab leads with the strategy that got furthest and says what its result hides', () => {
  const passes = (n: number) =>
    [0, 1, 2].map((i) => ({ label: String(i), need: '', got: '', passed: i < n }))
  const lost = strategy({
    id: 'rebound',
    gates: passes(1),
    result: { ...strategy().result, tStat: 9 },
  })
  const near = strategy({ gates: passes(2) })
  const nearer = strategy({
    id: 'shorts',
    gates: passes(2),
    result: { ...strategy().result, tStat: 1.3 },
  })
  assert.equal(strongest([lost, near, nearer])?.id, 'shorts')
  assert.equal(strongest([]), undefined)
  assert.equal(
    doubts(strategy()),
    'One SOL trade made $890 of the $2,400 profit, and the test’s last 260 days lost 4.6%.',
  )
  const losing = strategy()
  losing.result.dollars.net = -100
  assert.equal(doubts(losing), '', 'a losing result needs no warning')
  const steady = strategy({ parts: [], trace: null })
  assert.equal(doubts(steady), '')
  assert.equal(headline([lost, near, nearer]), '3 strategies tested. None passed.')
  assert.equal(
    headline([lost, strategy({ verdict: 'blocked' })]),
    '1 of 2 strategies need a reviewer.',
  )
  assert.equal(headline([strategy({ verdict: 'accepted' })]), '1 of 1 strategies passed.')
})

test('a study answers only when both practice periods agree', () => {
  const parts = (...said: StudyPart['outcome'][]) =>
    said.map((outcome, i) => part(i ? 'validation' : 'development', { outcome }))
  assert.equal(studyOutcome(parts('higher', 'higher')), 'higher')
  assert.equal(studyOutcome(parts('higher', 'lower')), 'unresolved')
  assert.equal(studyOutcome(parts('higher', 'insufficient')), 'insufficient')
  assert.equal(studyOutcome([]), 'insufficient')
  const few = [
    part('development'),
    part('validation', { high: { count: 3, net: -50 }, other: { count: 15, net: 5 } }),
  ]
  assert.equal(
    studyReason(few, 20),
    'Each group needs at least 20 drops. The first 780 days had 12 after high funding, and the next 260 days had 3 after high funding.',
  )
  assert.match(studyReason(parts('higher', 'lower'), 20), /includes zero/)
})

test('both chart lines start at zero', () => {
  assert.deepEqual(
    pairOf(
      [
        [0, 10000, 10000],
        [1, 11000, 9500],
      ],
      10000,
    ).map((line) => line.map((n) => Number(n.toFixed(6)))),
    [
      [0, 10],
      [0, -5],
    ],
  )
})

test('a paper run is read whole or not at all', () => {
  assert.deepEqual(parsePaper({ status: 'idle' }), { status: 'idle' })
  assert.equal(runOf(parsePaper({ status: 'damaged' })), null)
  assert.equal(runOf(undefined), null)
  assert.equal(runOf(parsePaper(running))?.equity, 10100)
  assert.throws(() => parsePaper({ status: 'trading' }), /Invalid/)
  assert.throws(() => parsePaper({ ...running, equity: null }), /Invalid/)
  assert.throws(() => parsePaper({ ...running, halted: 'broken' }), /Invalid/)
  assert.throws(() => parsePaper({ status: 'running' }), /Invalid/)
})

test('a held run says why, and whether the person has to act', () => {
  const run = parsePaper(running) as PaperRun
  const say = (change: Partial<PaperRun>) => pausedText({ ...run, ...change }, research().terms)
  assert.match(say({ halted: 'silence' }), /over 2 hours.*until you resume/)
  assert.match(say({ halted: 'drawdown' }), /until you resume/)
  assert.match(say({ halted: 'changed' }), /start a new one/)
  assert.match(say({ stopped: true }), /You stopped new trades/)
  // Both can hold at once. The text has to match the one button, which lifts the stop first.
  assert.match(say({ stopped: true, halted: 'silence' }), /You stopped new trades/)
  assert.match(say({ stopped: true, halted: 'changed' }), /start a new one/)
  assert.match(say({}), /daily loss limit.*midnight UTC/)
})

test('a command posts once and shows the reason when it is refused', async (t) => {
  const calls: { url: string; init?: RequestInit }[] = []
  const answers = [
    Response.json(running),
    Response.json({ error: 'refused', message: 'A paper run is already active.' }, { status: 409 }),
    Response.json({ error: 'quant_unavailable' }, { status: 503 }),
    Response.json({ status: 'surprise' }),
  ]
  t.mock.method(globalThis, 'fetch', async (url: string, init?: RequestInit) => {
    calls.push({ url, init })
    return answers.shift() as Response
  })
  const start = { action: 'start', rule: 'breakout', days: 30 } as const
  assert.equal((await sendPaper('http://localhost:1', start)).status, 'running')
  assert.equal(calls[0].url, 'http://localhost:1/v1/quant/bot')
  assert.equal(calls[0].init?.method, 'POST')
  assert.deepEqual(JSON.parse(String(calls[0].init?.body)), start)
  await assert.rejects(sendPaper('http://localhost:1', start), (error: Error) => {
    assert.ok(error instanceof PaperRefused)
    assert.equal(error.message, 'A paper run is already active.')
    return true
  })
  await assert.rejects(
    sendPaper('http://localhost:1', { action: 'stop' }),
    (error: Error) => !(error instanceof PaperRefused) && /503/.test(error.message),
  )
  await assert.rejects(sendPaper('http://localhost:1', { action: 'end' }), /Invalid/)
  await assert.rejects(sendPaper(undefined, { action: 'end' }), /Missing API address/)
  assert.equal(calls.length, 4)
})
