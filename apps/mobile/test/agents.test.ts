import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  bestLength,
  brief,
  compareText,
  type Followed,
  followText,
  isSame,
  lengthText,
  type Proposal,
  parseDesk,
  parseFollow,
  progressOf,
  type Round,
  sendDraft,
  sentence,
  stateOf,
  verdictText,
} from '../src/agents'
import { blank, FlexRefused, type Idea, lastText, nextText, type Tested } from '../src/flex'

const idea: Idea = { ...blank.idea, buy: [{ kind: 'weekday', day: 1 }], maxHours: 24 }
const check = (passed: boolean) => ({ label: 'A', need: '', got: '', passed, doubt: '' })
const proposal = (passed: number, of = 8, over: Partial<Proposal> = {}): Proposal => ({
  trial: 'A001',
  strategy: idea,
  name: 'Mondays',
  claim: 'it rises.',
  why: { other: '', recur: '', persist: '' },
  wrongIf: '',
  verdict: passed === of ? 'passed' : 'rejected',
  reason: 'It lost money.',
  ideas: 3,
  result: { netPct: 1, holdPct: 2, worstFallPct: 3, trades: 4, days: 100 },
  checks: Array.from({ length: of }, (_, i) => check(i < passed)),
  doubts: [],
  ...over,
})
const round = (proposals: Proposal[], over: Partial<Round> = {}): Round => ({
  id: '2027-01-05-1',
  at: '2027-01-05T10:00:00.000Z',
  topic: '',
  working: false,
  proposed: proposals.length,
  repeated: 0,
  unusable: 0,
  skeptic: true,
  problem: null,
  proposals,
  ...over,
})

test('the brief leads with the verdict and never calls a failed idea a success', () => {
  const title = (r: Round) => brief(r).title
  assert.equal(title(round([proposal(8)])), 'The idea passed every check.')
  assert.equal(title(round([proposal(8), proposal(2)])), '1 of 2 ideas passed every check.')
  const failed = brief(round([proposal(2), proposal(6, 8, { name: 'Dips' }), proposal(1)]))
  assert.deepEqual(
    [failed.title, failed.text],
    ['None of the 3 ideas passed.', 'Dips came closest with 6 of 8 checks. It lost money.'],
  )
  assert.equal(title(round([])), 'No idea was worth testing.')
  assert.equal(title(round([], { repeated: 2 })), 'Nothing new this time.')
  assert.equal(title(round([], { unusable: 1 })), 'Its ideas couldn’t be tested.')
  assert.equal(brief(round([], { problem: 'Why.' })).text, 'Why.')
  const never = proposal(0, 0, { verdict: 'rejected', reason: 'It never bought anything.' })
  assert.equal(brief(round([never])).text, 'It never bought anything.')
  assert.equal(verdictText(never), 'Never bought')
  assert.equal(verdictText({ ...never, verdict: null }), 'Waiting for its test')
  assert.equal(verdictText({ ...never, verdict: 'blocked' }), 'Couldn’t be tested')
  assert.deepEqual([sentence('it rises'), sentence('Up!'), sentence('')], ['It rises.', 'Up.', ''])
})

const day = 86400
const run = (over: Partial<Followed> = {}, checked = 10, trades = 10): Followed => ({
  id: '2027-01-05-1',
  name: 'Mondays',
  strategy: idea,
  from: day * 20000,
  to: day * 20030,
  days: 30,
  firstDays: 30,
  catchingUp: false,
  gone: [],
  start: 1000,
  status: 'running',
  nextAt: null,
  trouble: null,
  evidence: {
    netPct: 1,
    holdPct: 2,
    worstFallPct: 3,
    winPct: null,
    trades: 1000,
    days: 1000,
    passed: 1,
    checks: 8,
  },
  result: {
    checkedAt: day * (20000 + checked),
    value: 1001,
    netPct: 0.1,
    holdPct: 0.2,
    wins: 1,
    trades,
    costs: 1,
    open: [],
    closed: [],
    curve: [],
  },
  review: null,
  ...over,
})

test('live trading is compared with the test only once there is enough of it', () => {
  assert.match(compareText(run()), /about 30 trades a month\. It is now trading about as often as/)
  assert.match(compareText(run({}, 10, 30)), /more often than/)
  assert.match(compareText(run({}, 10, 2)), /less often than/)
  assert.match(compareText(run({}, 1, 1)), /needs more time/)
  const rare = run()
  rare.evidence.trades = 10
  assert.match(compareText(rare), /one trade every 100 days, so it needs more time/)
  assert.match(followText(run()), /^Prices up to .* · ends /)
  assert.match(followText(run({ status: 'waiting', nextAt: 5 })), /^Starts .* · first result about/)
  assert.match(followText(run({ status: 'stopped' })), /^You stopped it /)
  assert.match(followText(run({ result: null })), /isn’t ready/)
  assert.match(followText(run({ catchingUp: true })), /^Catching up/)
  assert.equal(stateOf(run({ catchingUp: true, result: null })), 'Catching up')
  assert.equal(stateOf(run({ catchingUp: true })), 'Following')
  const early = run({ status: 'stopped', result: null, to: day * 20000 })
  assert.match(followText(early), /stopped it before its first hour/)
  assert.match(compareText(early), /too short to compare/)
})

test('the suggested length is the shortest that gives enough evidence, and says when none does', () => {
  const lengths = [30, 90, 180, 365]
  const often = { trades: 3000, days: 1000 }
  const sometimes = { trades: 700, days: 1000 }
  const rarely = { trades: 20, days: 1000 }
  assert.deepEqual(
    [often, sometimes, rarely].map((p) => bestLength(lengths, p)),
    [90, 180, 365],
  )
  // A hundred trades in a month still see only one kind of market.
  assert.equal(
    lengthText(lengths, 30, { trades: 5000, days: 1000 }),
    'Expect about 150 trades, going by the test. That is too short to judge it. 90 days should be enough.',
  )
  assert.match(lengthText(lengths, 90, sometimes), /about 63 trades.* too few .* 180 days should/)
  assert.match(lengthText(lengths, 180, sometimes), /That should be enough to judge it\.$/)
  assert.match(lengthText(lengths, 365, rarely), /about 7 trades.* too rarely .* even in 1 year/)
})

test('a changed strategy is never mistaken for the one being followed', () => {
  const r = run({ gone: ['FTM'] })
  assert.equal(isSame(r, { ...idea, coins: [...idea.coins, 'FTM'], year: 2024 }), true)
  assert.equal(isSame(r, { ...idea, every: idea.every === 1 ? 4 : 1 }), false)
  assert.equal(isSame(r, { ...idea, sizePct: 5 }), false)
})

test('a run is only called ready with enough days and enough trades', () => {
  const early = progressOf(run({}, 12, 4))
  assert.deepEqual([early.ready, early.title], [false, 'Too early to judge'])
  assert.match(early.text, /^It needs 96 more finished trades and 78 more days\./)
  assert.match(progressOf(run({}, 200, 99)).text, /^It needs 1 more finished trade\./)
  assert.equal(progressOf(run({}, 89, 500)).ready, false)
  assert.equal(progressOf(run({}, 90, 100)).title, 'Enough to judge')
  assert.equal(progressOf(run({ status: 'finished' }, 30, 9)).title, 'Too little to judge')
  assert.match(progressOf(run({ result: null })).text, /100 more finished trades and 90 more days/)
})

test('answers are checked before a screen sees them', async () => {
  const desk = {
    ready: true,
    prices: true,
    allowance: { left: 3, limit: 40 },
    trials: 1,
    now: { stage: 'testing', done: 0, of: 2 },
    runs: [round([proposal(3)])],
  }
  assert.equal(parseDesk(JSON.parse(JSON.stringify(desk))).runs[0].proposals[0].name, 'Mondays')
  assert.throws(() => parseDesk({ ...desk, now: { stage: 'trading', done: 0, of: 1 } }))
  assert.throws(() =>
    parseFollow({ runs: [{ ...run(), status: 'live' }], most: 5, days: [30], coach: true }),
  )
  assert.equal(parseFollow({ runs: [run()], most: 5, days: [30], coach: true }).runs.length, 1)
  const real = globalThis.fetch
  try {
    globalThis.fetch = async () =>
      Response.json({ error: 'refused', message: 'No key.' }, { status: 409 })
    await assert.rejects(
      sendDraft('http://test', { text: 'x' }),
      (e: Error) => e instanceof FlexRefused && e.message === 'No key.',
    )
    globalThis.fetch = async () => Response.json({ name: 'A' })
    await assert.rejects(sendDraft('http://test', { text: 'x' }))
  } finally {
    globalThis.fetch = real
  }
})

test('a changed strategy is shown beside the last one without calling it better', () => {
  const last = { netPct: -4.21, passed: 2, checks: 8 } as Tested
  const now = {
    result: { netPct: 3, trades: 9 },
    checks: [check(true), check(false)],
  } as Parameters<typeof lastText>[0]
  assert.equal(
    lastText(now, last),
    'Your last test: −4.2% with 2 of 8 checks passed. This one: +3.0% with 1.',
  )
  assert.match(lastText(now, { ...last, checks: 0 }), /it never bought anything/)
  assert.match(nextText(now), /^Next: read the failed check below/)
  assert.match(nextText({ ...now, checks: [check(true)] }), /follow it on live prices/)
})
