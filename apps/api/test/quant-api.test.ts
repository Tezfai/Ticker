import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { createApi, isNearby } from '../src/app.js'
import { createQuant } from '../src/quant/index.js'
import type { Kraken } from '../src/quant/kraken.js'
import { createKraken, parsePage, walk } from '../src/quant/kraken.js'
import { codePrint } from '../src/quant/report.js'
import { createLedger, save } from '../src/quant/store.js'

const root = mkdtempSync(join(tmpdir(), 'quant-api-'))
after(() => rmSync(root, { recursive: true, force: true }))
const none = undefined
const serve = (quant?: ReturnType<typeof createQuant>) =>
  createApi(none, none, none, none, none, none, none, none, quant)

const quiet = {
  quotes: async () => [],
  recentRates: async () => [],
  ticks: async () => ({ at: 0, prices: new Map([['PF_XBTUSD', { bid: 1, ask: 2 }]]) }),
} as unknown as Kraken

function withReport() {
  const folder = mkdtempSync(join(root, 'run-'))
  const ledger = createLedger(folder)
  ledger.append({ event: 'note', text: 'Nothing was scored before this.' })
  ledger.append({ event: 'registered', trial: 'T01', id: 'breakout', version: 1 })
  ledger.append({ event: 'scored', trial: 'T01', run: 'r1', verdict: 'rejected' })
  const strategies = [
    {
      id: 'breakout',
      trial: 'T01',
      version: 1,
      verdict: 'rejected',
      reason: 'It lost money.',
      result: { trades: 100, days: 1000, maxDrawdownPct: 5 },
    },
  ]
  save(join(folder, 'reports', 'latest.json'), '{"run":"r1"}')
  save(
    join(folder, 'reports', 'r1', 'report.json'),
    JSON.stringify({ run: 'r1', prints: { code: codePrint() }, strategies }),
  )
  return createQuant({ folder, kraken: quiet })
}

test('without the lab every quant route is absent', async () => {
  const api = serve()
  assert.equal((await api.inject('/v1/quant')).statusCode, 404)
  assert.equal((await api.inject('/v1/quant/bot')).statusCode, 404)
  const post = await api.inject({ method: 'POST', url: '/v1/quant/bot', payload: {} })
  assert.equal(post.statusCode, 404)
})

test('an empty lab answers plainly and a finished one includes its ledger', async () => {
  const empty = serve(createQuant({ folder: join(root, 'nothing'), kraken: quiet }))
  assert.deepEqual((await empty.inject('/v1/quant')).json(), { report: null })
  assert.deepEqual((await empty.inject('/v1/quant/bot')).json(), { status: 'idle' })
  const response = await serve(withReport()).inject('/v1/quant')
  assert.equal(response.headers['cache-control'], 'private, no-store')
  const body = response.json()
  assert.equal(body.current, true)
  assert.equal(body.report.strategies[0].verdict, 'rejected')
  assert.equal(body.ledger[0].result, 'rejected')
  assert.equal(body.ledger[0].runs, 1)
  assert.equal(body.notes.length, 1)
})

test('paper commands are checked, and refused with a reason when they do not apply', async () => {
  const quant = withReport()
  const api = serve(quant)
  const send = (payload: object, remoteAddress = '192.168.1.20') =>
    api.inject({ method: 'POST', url: '/v1/quant/bot', payload, remoteAddress })
  const outside = await send({ action: 'start', rule: 'breakout', days: 30 }, '203.0.113.9')
  assert.equal(outside.statusCode, 404)
  for (const bad of [
    {},
    { action: 'buy' },
    { action: 'start', rule: 'breakout' },
    { action: 'start', rule: 'breakout', days: 7 },
    { action: 'start', rule: 'martingale', days: 30 },
    { action: 'start', rule: 'breakout', days: 30, equity: 1e6 },
    { action: 'stop', force: true },
  ])
    assert.equal((await send(bad)).statusCode, 400, JSON.stringify(bad))
  const early = await send({ action: 'stop' })
  assert.equal(early.statusCode, 409)
  assert.equal(early.json().message, 'No paper run is active.')
  const started = await send({ action: 'start', rule: 'breakout', days: 30 })
  assert.equal(started.statusCode, 200)
  assert.equal(started.json().status, 'running')
  assert.equal(started.json().evidence.verdict, 'rejected')
  assert.equal((await send({ action: 'stop' })).json().stopped, true)
  await quant.bot.close()
})

test('only this computer and its home network count as nearby', () => {
  for (const near of [
    '127.0.0.1',
    '::1',
    '::ffff:192.168.0.4',
    '10.1.2.3',
    '172.20.0.1',
    'fe80::1',
  ])
    assert.equal(isNearby(near), true, near)
  for (const far of ['8.8.8.8', '172.32.0.1', '193.168.0.1', '::ffff:8.8.8.8', '2001:db8::1', ''])
    assert.equal(isNearby(far), false, far)
})

const page = (rows: (string | null)[][], start = 1000 * 300) => ({
  result: {
    timestamp: rows.map((_, i) => start + i * 300),
    data: {
      bid: { bestPrice: rows.map((r) => r[0]), slippage1k: rows.map((r) => r[2]) },
      ask: { bestPrice: rows.map((r) => r[1]), slippage1k: rows.map((r) => r[3]) },
    },
  },
})

test('order book history keeps gaps, marks repeats and refuses disorder', () => {
  const rows = [
    ['99', '101', '98', '102'],
    ['99', '101', '98', '102'],
    [null, null, null, null],
    ['105', '104', '103', '106'],
    ['100', '101', null, '102'],
  ]
  const from = 1000 * 300
  const result = parsePage(page(rows), from, from + 3000)
  assert.deepEqual(
    result.quotes.map((q) => q.fresh),
    [true, false, true, true],
  )
  assert.equal(result.empty, 1)
  assert.equal(result.invalid, 1, 'a crossed quote is counted')
  assert.ok(Number.isNaN(result.quotes[3].sell), 'a missing price is not zero')
  assert.throws(() => parsePage(page(rows), from + 300, from + 3000), /out of order/)
  const short = page(rows)
  short.result.data.bid.bestPrice.pop()
  assert.throws(() => parsePage(short, from, from + 3000), /different lengths/)
  assert.throws(() => parsePage({ error: 'x' }, 0, 1), /Unexpected Kraken response/)
})

test('a fill uses as many price levels as the order needs, or none at all', () => {
  const asks: [number, number][] = [
    [100, 1],
    [101, 1],
    [110, 5],
  ]
  assert.equal(walk(asks, 1), 100)
  assert.equal(walk(asks, 2), 100.5)
  assert.equal(walk(asks, 10), null)
})

test('the client retries busy answers, gives up on refusals and sorts the book', async () => {
  const urls: string[] = []
  const client = (answers: (() => Response)[]) =>
    createKraken(async (url) => {
      urls.push(String(url))
      const next = answers.shift()
      if (!next) throw new Error('Too many calls')
      return next()
    }, 1)
  const book = () =>
    Response.json({
      serverTime: '2026-01-01T00:00:00.500Z',
      orderBook: {
        bids: [
          [98, 1],
          [99, 2],
        ],
        asks: [
          [102, 1],
          [101, 3],
        ],
      },
    })
  const busy = client([() => new Response('', { status: 429 }), book])
  const result = await busy.book('PF_XBTUSD')
  assert.deepEqual([result.bids[0][0], result.asks[0][0]], [99, 101])
  assert.equal(result.at, Date.parse('2026-01-01T00:00:00.500Z') / 1000)
  const refused = client([() => new Response('', { status: 404 }), book])
  await assert.rejects(refused.book('PF_XBTUSD'), /answered 404/)
  assert.equal(urls.length, 3)
  const offline = client([1, 2, 3, 4].map(() => () => assert.fail('fetch failed')))
  await assert.rejects(offline.ticks(), { message: 'Kraken could not be reached' })
  assert.equal(urls.length, 7)
  const garbled = client([() => new Response('<html>')])
  await assert.rejects(garbled.ticks(), { message: 'Unexpected Kraken response' })
  assert.ok(urls.every((u) => u.startsWith('https://futures.kraken.com/')))
})
