import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createApi } from '../src/app.js'
import { createFeed, eventReaction, issuers, parseFilings } from '../src/filings.js'
import { createResearch } from '../src/research.js'

const now = Date.parse('2026-12-23T12:00:00Z')
const rows = [
  ['0000000001-26-000004', '2026-12-22T21:30:40.000Z', '8-K', '9.01,2.02', 'results.htm'],
  ['0000000001-26-000003', '2026-12-20T10:00:00.000Z', '10-Q/A', '', '../../escape.htm'],
  ['0000000001-26-000002', '2026-12-19T10:00:00.000Z', '424B2', '', 'note.htm'],
  ['0000000001-26-000001', '2025-01-02T10:00:00.000Z', '10-K', '', 'old.htm'],
]
const column = (n: number) => rows.map((row) => row[n])
const payload = {
  filings: {
    recent: {
      accessionNumber: column(0),
      acceptanceDateTime: column(1),
      form: column(2),
      items: column(3),
      primaryDocument: column(4),
    },
  },
}

test('filings keep relevant recent forms with safe source links and decoded items', () => {
  const found = parseFilings(payload, issuers[0], now - 120 * 86_400_000)
  assert.deepEqual(
    found.map((f) => [f.form, f.title, f.importance]),
    [
      ['8-K', 'Financial results', 3],
      ['10-Q/A', 'Quarterly report (amended)', 3],
    ],
  )
  const folder = 'https://www.sec.gov/Archives/edgar/data/320193'
  assert.equal(found[0].url, `${folder}/000000000126000004/results.htm`)
  assert.equal(found[0].indexUrl, `${folder}/000000000126000004/0000000001-26-000004-index.htm`)
  assert.deepEqual(found[0].itemLabels, [
    'Item 9.01 · Financial statements and exhibits',
    'Item 2.02 · Financial results',
  ])
  assert.equal(found[1].url, `${folder}/000000000126000003/0000000001-26-000003-index.htm`)
  assert.equal(found[1].amended, true)
  assert.equal(found[1].revisions.length, 1)
  assert.throws(() => parseFilings({}, issuers[0], 0))
})

test('amendments collapse into one canonical event while preserving revision history', () => {
  const amendedPayload = {
    filings: {
      recent: {
        accessionNumber: [
          '0000000001-26-000012',
          '0000000001-26-000010',
          '0000000001-26-000021',
          '0000000001-26-000020',
        ],
        acceptanceDateTime: [
          '2026-12-21T16:00:00.000Z',
          '2026-12-10T21:00:00.000Z',
          '2026-12-18T14:00:00.000Z',
          '2026-12-18T12:00:00.000Z',
        ],
        form: ['10-Q/A', '10-Q', '8-K', '8-K'],
        items: ['', '', '7.01', '5.02'],
        primaryDocument: ['q-amend.htm', 'q-orig.htm', 'regfd.htm', 'exec.htm'],
        reportDate: ['2026-09-30', '2026-09-30', '2026-12-18', '2026-12-18'],
      },
    },
  }
  const found = parseFilings(amendedPayload, issuers[0], now - 120 * 86_400_000)
  // 10-Q + 10-Q/A collapse into 1 canonical event; two separate unamended 8-Ks stay separate.
  assert.equal(found.length, 3)
  const quarterly = found.find((e) => e.reportDate === '2026-09-30')
  assert.ok(quarterly)
  assert.equal(quarterly.id, '0000000001-26-000010')
  assert.equal(quarterly.form, '10-Q/A')
  assert.equal(quarterly.amended, true)
  assert.equal(quarterly.filedAt, '2026-12-21T16:00:00.000Z')
  assert.deepEqual(
    quarterly.revisions.map((r) => r.id),
    ['0000000001-26-000010', '0000000001-26-000012'],
  )
})

test('eventReaction computes deterministic close-to-close moves without fabricating missing bars', () => {
  const history = [
    { date: '2026-12-18', close: 200 },
    { date: '2026-12-21', close: 210 },
    { date: '2026-12-22', close: 205 },
  ]
  const weekendFiling = eventReaction('2026-12-20T15:00:00.000Z', history)
  assert.deepEqual(weekendFiling, {
    source: 'Alpha Vantage',
    beforeDate: '2026-12-18',
    beforeClose: 200,
    afterDate: '2026-12-21',
    afterClose: 210,
    changePct: 5,
  })
  // Filing before any prior trading bar returns null rather than inventing 0%.
  assert.equal(eventReaction('2026-12-18T15:00:00.000Z', history), null)
  // Stale gap (>5 days) returns null.
  assert.equal(eventReaction('2026-12-10T15:00:00.000Z', history), null)
})

test('the feed deduplicates, caches and reports companies it could not refresh', async () => {
  let calls = 0
  const agents = new Set<string | null>()
  const feed = createFeed({
    contact: 'fixture@example.invalid',
    now: () => now,
    gapMs: 0,
    fetcher: async (url, init) => {
      calls++
      agents.add(new Headers(init?.headers).get('user-agent'))
      return String(url).includes('0001045810')
        ? new Response('', { status: 500 })
        : Response.json(payload)
    },
  })
  const [first, second] = await Promise.all([feed(), feed()])
  await feed()
  assert.equal(calls, issuers.length)
  assert.deepEqual([...agents], ['Ticker development fixture@example.invalid'])
  assert.deepEqual(first, second)
  assert.equal(first.items.length, 2)
  assert.deepEqual(first.unavailable, ['NVDA'])
  assert.equal(first.checkedAt, '2026-12-23T12:00:00.000Z')
})

test('event and security-event routes return canonical detail, cached reaction and clean 404s', async (t) => {
  let alphaCalls = 0
  const feed = createFeed({
    contact: 'fixture@example.invalid',
    now: () => now,
    gapMs: 0,
    fetcher: async (url) =>
      String(url).includes('0000320193')
        ? Response.json(payload)
        : Response.json({
            filings: {
              recent: {
                accessionNumber: [],
                acceptanceDateTime: [],
                form: [],
                items: [],
                primaryDocument: [],
              },
            },
          }),
  })
  const research = createResearch(
    { alpha: 'fixture' },
    async (url) => {
      if (String(url).includes('alphavantage')) {
        alphaCalls++
        return Response.json({
          'Meta Data': { '2. Symbol': 'AAPL' },
          'Time Series (Daily)': {
            '2026-12-22': {
              '1. open': '202',
              '2. high': '212',
              '3. low': '200',
              '4. close': '210',
            },
            '2026-12-21': {
              '1. open': '198',
              '2. high': '204',
              '3. low': '197',
              '4. close': '200',
            },
          },
        })
      }
      throw new Error()
    },
    () => now,
  )
  const api = createApi(feed, undefined, undefined, undefined, research)
  t.after(() => api.close())

  // Security events endpoint returns AAPL events and 404s on unknown symbol.
  const sec = await api.inject('/v1/securities/AAPL/events')
  assert.equal(sec.statusCode, 200)
  assert.equal(sec.json().items.length, 2)
  assert.equal((await api.inject('/v1/securities/NOPE/events')).statusCode, 404)

  // Opening an event with cold cache does NOT burn an Alpha Vantage request.
  const cold = await api.inject('/v1/events/0000000001-26-000004')
  assert.equal(cold.statusCode, 200)
  assert.equal(alphaCalls, 0)
  assert.equal(cold.json().reaction, null)
  assert.equal(cold.json().related.length, 1)

  // Once AAPL detail warms the daily history cache, the event returns the deterministic reaction.
  await research('AAPL')
  assert.equal(alphaCalls, 1)
  const warm = await api.inject('/v1/events/0000000001-26-000004')
  assert.equal(warm.statusCode, 200)
  assert.equal(alphaCalls, 1)
  assert.equal(warm.json().reaction.changePct, 5)

  assert.equal((await api.inject('/v1/events/invalid-id')).statusCode, 404)
  assert.equal((await api.inject('/v1/events/9999999999-26-999999')).statusCode, 404)
})

test('the feed route fails clearly when unconfigured or unavailable', async (t) => {
  const down = createFeed({
    contact: 'fixture@example.invalid',
    gapMs: 0,
    fetcher: async () => new Response('', { status: 403 }),
  })
  for (const [source, error] of [
    [undefined, 'feed_unconfigured'],
    [down, 'feed_unavailable'],
  ] as const) {
    const api = createApi(source)
    t.after(() => api.close())
    const response = await api.inject({ url: '/v1/feed' })
    assert.equal(response.statusCode, 503)
    assert.deepEqual(response.json(), { error })
  }
})
