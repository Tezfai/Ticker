import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createApi } from '../src/app.js'
import { createCrypto } from '../src/crypto.js'

const time = '2026-12-23T12:00:00Z'
const example = {
  id: 'bitcoin',
  current_price: 200,
  price_change_percentage_24h: 1.5,
  last_updated: time,
  sparkline_in_7d: { price: [201, 202, 199] },
  extra: 'ignore',
}
const clock = () => Date.parse(time)

test('crypto route coalesces, returns only normalized fields and refreshes at five minutes', async (t) => {
  let calls = 0
  let now = clock()
  const read = createCrypto(
    'test-only',
    async (url, init) => {
      calls++
      const target = new URL(String(url))
      assert.equal(
        target.origin + target.pathname,
        'https://api.coingecko.com/api/v3/coins/markets',
      )
      const ids = target.searchParams.get('ids')?.split(',') ?? []
      assert.equal(new Set(ids).size, 50)
      assert.equal(target.searchParams.get('per_page'), '50')
      assert.equal(target.searchParams.get('sparkline'), 'true')
      assert.equal(target.searchParams.get('vs_currency'), 'usd')
      assert.equal(new Headers(init?.headers).get('x-cg-demo-api-key'), 'test-only')
      assert.equal(init?.redirect, 'error')
      return Response.json([example])
    },
    () => now,
  )
  const api = createApi(undefined, undefined, read)
  t.after(() => api.close())
  await Promise.all([read(), read()])
  now += 299999
  const result = await api.inject('/v1/crypto')
  assert.equal(result.statusCode, 200)
  assert.equal(result.headers['cache-control'], 'private, no-store')
  assert.deepEqual(result.json(), {
    source: 'CoinGecko',
    currency: 'USD',
    rows: [{ id: 'bitcoin', price: 200, change24h: 1.5, updatedAt: time, week: [201, 202, 199] }],
  })
  assert.equal(calls, 1)
  now++
  await read()
  assert.equal(calls, 2)
})

test('partial crypto batch omits impossible prices and timestamps without inventing changes or chart points', async () => {
  const data = await createCrypto(
    'test-only',
    async () =>
      Response.json([
        { ...example, current_price: -1 },
        { ...example, id: 'ethereum', last_updated: '2026-12-24T00:00:00Z' },
        {
          ...example,
          id: 'solana',
          price_change_percentage_24h: null,
          sparkline_in_7d: { price: [3, null, 5] },
        },
      ]),
    clock,
  )()
  assert.deepEqual(data.rows, [
    { id: 'solana', price: 200, change24h: null, updatedAt: time, week: [] },
  ])
  await assert.rejects(
    createCrypto('test-only', async () => Response.json([example, example]), clock)(),
  )
})

test('disabled feed, failed request and upstream quota surface distinct errors without leaking payloads', async (t) => {
  const off = createApi()
  const broken = createApi(
    undefined,
    undefined,
    createCrypto('test-only', async () => new Response('private', { status: 500 }), clock),
  )
  let count = 0
  const limited = createApi(
    undefined,
    undefined,
    createCrypto(
      'test-only',
      async () => {
        count++
        return new Response(null, { status: 429, headers: { 'Retry-After': '900' } })
      },
      clock,
    ),
  )
  t.after(async () => {
    await Promise.all([off.close(), broken.close(), limited.close()])
  })
  assert.equal((await off.inject('/v1/crypto')).statusCode, 404)
  const failure = await broken.inject('/v1/crypto')
  assert.equal(failure.statusCode, 503)
  assert.deepEqual(failure.json(), { error: 'crypto_unavailable' })
  for (let i = 0; i < 2; i++) {
    const res = await limited.inject('/v1/crypto')
    assert.equal(res.statusCode, 429)
    assert.equal(res.headers['retry-after'], '900')
  }
  assert.equal(count, 1)
})
