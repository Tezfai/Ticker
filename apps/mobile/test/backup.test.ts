import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createAlertRule } from '../src/alerts'
import {
  BackupError,
  backupName,
  combine,
  countOf,
  decodeBackup,
  encodeBackup,
  isEmpty,
  type Kept,
  loadKept,
  readKept,
} from '../src/backup'
import { bookStore } from '../src/book'
import { emptyFlex, type Idea, keyOf, type Tested, testLimit } from '../src/flex'
import { type History, noHistory } from '../src/history'
import { recordKey, sessionStore } from '../src/sessionStore'
import { appendRevision, createThesis, invalidateThesis, maxTheses } from '../src/theses'

const now = Date.parse('2027-01-02T15:00:00Z')
const day = 86_400_000
const user = 'account-0001'

const thesis = (id: string, at = now - 9 * day) =>
  createThesis(
    {
      assetKind: 'USD',
      assetId: 'AAPL',
      symbol: 'AAPL',
      currency: 'USD',
      direction: 'bullish',
      horizon: '30d',
      disclosure: 'long',
      summary: 'Invented summary for “this” test. 📱',
      invalidation: 'Margins fall below 40%',
      targetPrice: 220,
      entryPrice: 200,
      entryAt: new Date(at).toISOString(),
      entrySource: 'Finnhub',
    },
    id,
    at,
  )
const rule = (id: string, threshold: number) =>
  createAlertRule(
    {
      assetKind: 'USD',
      assetId: 'AAPL',
      symbol: 'AAPL',
      currency: 'USD',
      kind: 'price_above',
      threshold,
    },
    id,
    now,
  )
const idea = (maxHours: number) =>
  ({
    coins: ['BTC'],
    buy: [{ kind: 'rsi', side: 'below', value: 25, bar: 24 }],
    buyAll: false,
    sell: [],
    stopPct: null,
    targetPct: null,
    trailPct: 10,
    maxHours,
    sizePct: 50,
    every: 1,
    year: null,
  }) as unknown as Idea
const tested = (hours: number, at: number): Tested => ({
  name: `After ${hours}`,
  idea: idea(hours),
  at,
  netPct: 1,
  holdPct: 2,
  passed: 1,
  checks: 8,
})
const flex = (...hours: number[]) => ({
  ideas: hours.length,
  seen: hours.map((h) => keyOf(idea(h))),
  tests: hours.map((h) => tested(h, h)),
})
const story = (letter: string) => ({
  id: letter.repeat(64),
  source: 'CoinDesk' as const,
  url: `https://www.coindesk.com/test/${letter}`,
  title: 'Bitcoin update',
  publishedAt: '2026-12-22T15:00:00Z',
})
/** One recorded day after another, from 1 December. */
const history = (days: number): History => ({
  units: { AAPL: '3' },
  at: now - day,
  points: Array.from({ length: days }, (_, i) => ({
    day: `2026-12-${String(i + 1).padStart(2, '0')}`,
    value: { USD: 60000n + BigInt(i), CAD: 82000n },
    moved: { USD: i ? 1n : 0n, CAD: 0n },
  })),
})
const full = (): Kept => ({
  holdings: {
    holdings: { AAPL: '3', bitcoin: '0.02' },
    paid: { AAPL: { amount: '600.50', currency: 'CAD' } },
  },
  history: history(3),
  theses: [thesis('t-1')],
  alerts: {
    rules: [rule('r-1', 250)],
    deliveries: [
      {
        id: 'd-1',
        deliveryKey: 'r-1:one',
        ruleId: 'r-1',
        assetKind: 'USD',
        assetId: 'AAPL',
        symbol: 'AAPL',
        title: 'AAPL rose',
        detail: 'Invented',
        triggeredAt: '2026-12-30T15:00:00.000Z',
        read: true,
      },
    ],
  },
  reading: [story('a')],
  flex: flex(48, 24),
})
const none = (): Kept => ({
  holdings: { holdings: {}, paid: {} },
  history: noHistory,
  theses: [],
  alerts: { rules: [], deliveries: [] },
  reading: [],
  flex: emptyFlex,
})
/** A phone that stops working after `life` storage steps. */
function phone(disk = new Map<string, string>(), life = Number.POSITIVE_INFINITY) {
  let left = life
  const step = () => {
    if (left-- <= 0) throw new Error('closed')
  }
  return {
    disk,
    async getItemAsync(k: string) {
      step()
      return disk.get(k) ?? null
    },
    async setItemAsync(k: string, v: string) {
      step()
      assert.ok(Buffer.byteLength(v) <= 2048)
      disk.set(k, v)
    },
    async deleteItemAsync(k: string) {
      step()
      disk.delete(k)
    },
  }
}

test('a backup brings everything to an empty phone, for any account', async () => {
  const text = encodeBackup(full(), now)
  const { kept, savedAt } = decodeBackup(text, now)
  assert.deepEqual(kept, full())
  assert.equal(savedAt, '2027-01-02T15:00:00.000Z')
  assert.equal(text.includes(user), false)
  assert.match(backupName(now), /^Ticker backup 2027-01-0\d\.json$/)
  const to = phone()
  await loadKept(to, 'another', kept, now)
  assert.deepEqual(await readKept(to, 'another', now), { kept: full(), damaged: [] })
  assert.equal(isEmpty((await readKept(to, user, now)).kept), true)
})

test('other files, cut off files and altered records are refused as a whole', () => {
  const text = encodeBackup(full(), now)
  const refuse = (value: string, reason: RegExp) =>
    assert.throws(
      () => decodeBackup(value, now),
      (e) => e instanceof BackupError && reason.test(e.message),
      value.slice(0, 80),
    )
  for (const value of ['', 'null', '[]', '{}', '"ticker"', 'hello', text.slice(0, -5)])
    refuse(value, /isn’t a Ticker backup/)
  refuse(JSON.stringify({ ...JSON.parse(text), version: 3 }), /newer Ticker/)
  const change = (edit: (file: ReturnType<typeof JSON.parse>) => void) => {
    const file = JSON.parse(text)
    edit(file)
    refuse(JSON.stringify(file), /damaged/)
  }
  change((f) => delete f.holdings)
  change((f) => delete f.theses)
  change((f) => delete f.history)
  change((f) => (f.history.days = f.history.days.replace('20261202', '20261201')))
  change((f) => delete f.alerts)
  change((f) => delete f.reading)
  change((f) => delete f.flex)
  change((f) => delete f.version)
  change((f) => (f.savedAt = 'yesterday'))
  change((f) => (f.holdings.units.AAPL = '-3'))
  change((f) => (f.holdings.units.NOPE = '3'))
  change((f) => (f.theses[0].entryPrice = 0))
  change((f) => (f.alerts.rules[0].threshold = 'x'))
  change((f) => (f.alerts.deliveries[0].read = 'x'))
  change((f) => (f.reading[0].url = 'https://example.com/other'))
  change((f) => (f.flex.tests[0].netPct = 'x'))
  // Fewer ideas than were seen would make a lucky result look better than it is.
  change((f) => (f.flex.ideas = 1))
})

test('a file from before the history still loads and leaves the phone’s own history', () => {
  const { history: _, ...older } = JSON.parse(encodeBackup(full(), now))
  const { kept } = decodeBackup(JSON.stringify({ ...older, version: 1 }), now)
  assert.deepEqual(kept, { ...full(), history: noHistory })
  const mine = { ...none(), history: history(2) }
  assert.deepEqual(combine(mine, kept).kept.history, history(2))
  // The longer record wins in both directions.
  assert.deepEqual(combine(mine, full()).kept.history, history(3))
  assert.deepEqual(combine(full(), mine).kept.history, history(3))
})

test('loading replaces holdings and only adds to everything else', () => {
  const mine: Kept = {
    holdings: { holdings: { KO: '9' }, paid: {} },
    history: history(2),
    theses: [thesis('t-2', now - day)],
    alerts: { rules: [rule('r-9', 250), rule('r-2', 300)], deliveries: [] },
    reading: [story('b')],
    flex: { ...flex(24), ideas: 7 },
  }
  const { kept, left } = combine(mine, full())
  assert.deepEqual(kept.holdings, full().holdings)
  assert.deepEqual(
    kept.theses.map((t) => t.id),
    ['t-2', 't-1'],
  )
  // The same alert made on both phones would fire twice.
  assert.deepEqual(kept.alerts.rules.map((r) => r.id).sort(), ['r-2', 'r-9'])
  assert.equal(kept.alerts.deliveries.length, 1)
  assert.deepEqual(
    kept.reading.map((x) => x.id[0]),
    ['b', 'a'],
  )
  assert.equal(kept.flex.ideas, 7)
  assert.deepEqual(countOf(kept), {
    holdings: 2,
    history: 3,
    theses: 2,
    alerts: 2,
    reading: 2,
    flex: 2,
  })
  assert.deepEqual(left, { theses: 0, alerts: 0, reading: 0, flex: 0 })
  // A second time changes nothing, and an empty file takes nothing away.
  assert.deepEqual(combine(kept, full()).kept, kept)
  assert.deepEqual(combine(kept, none()).kept, kept)
})

test('an older backup can’t undo the outcome or the changes of a thesis', () => {
  const old = thesis('t-1')
  const revised = appendRevision(
    old,
    { summary: 'Another invented summary.', invalidation: 'Margins fall', note: 'Changed' },
    now - 5 * day,
  )
  const wrong = invalidateThesis(
    revised,
    150,
    new Date(now - day).toISOString(),
    'Margins fell below 40%',
    now,
  )
  for (const later of [revised, wrong]) {
    const [a, b] = [
      { ...none(), theses: [old] },
      { ...none(), theses: [later] },
    ]
    assert.deepEqual(combine(a, b).kept.theses, [later])
    assert.deepEqual(combine(b, a).kept.theses, [later])
  }
})

test('full lists keep what is on the phone and count what did not fit', () => {
  const mine = {
    ...none(),
    theses: Array.from({ length: maxTheses - 1 }, (_, i) => thesis(`mine-${i}`)),
    flex: flex(...Array.from({ length: testLimit }, (_, i) => i + 1)),
  }
  const file = { ...none(), theses: [thesis('a', now), thesis('b', now)], flex: flex(99) }
  const { kept, left } = combine(mine, file)
  assert.equal(kept.theses.length, maxTheses)
  assert.equal(kept.theses.filter((t) => t.id.startsWith('mine')).length, maxTheses - 1)
  assert.deepEqual(left, { theses: 1, alerts: 0, reading: 0, flex: 1 })
  assert.equal(kept.flex.ideas, testLimit + 1)
})

test('a load that is cut off at any point can be finished with the same file', async () => {
  const before = phone()
  await bookStore(before, user).write({ KO: '9' }, {})
  await sessionStore(before).setItem(
    recordKey('theses', user),
    JSON.stringify([thesis('t-2', now - day)]),
  )
  const whole = phone(new Map(before.disk))
  const expected = (await loadKept(whole, user, full(), now)).kept
  for (let life = 0; ; life++) {
    const disk = new Map(before.disk)
    const done = await loadKept(phone(disk, life), user, full(), now).then(
      () => true,
      () => false,
    )
    const between = await readKept(phone(disk), user, now)
    assert.deepEqual(between.damaged, [], `damaged after ${life} steps`)
    assert.ok(between.kept.theses.some((t) => t.id === 't-2'))
    assert.ok(countOf(between.kept).holdings > 0)
    await loadKept(phone(disk), user, full(), now)
    assert.deepEqual((await readKept(phone(disk), user, now)).kept, expected)
    if (done) break
  }
})

test('a damaged record is named, and a phone that can’t be read is never taken for empty', async () => {
  const from = phone()
  await sessionStore(from).setItem(recordKey('theses', user), '[{}]')
  await bookStore(from, user).write({ KO: '9' }, {})
  const { kept, damaged } = await readKept(from, user, now)
  assert.deepEqual(damaged, ['theses'])
  assert.equal(countOf(kept).holdings, 1)
  const disk = new Map(from.disk)
  await assert.rejects(loadKept(phone(disk, 3), user, full(), now))
  assert.deepEqual(disk, from.disk)
})
