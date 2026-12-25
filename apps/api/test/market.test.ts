import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createApi } from '../src/app.js'
import { config } from '../src/config.js'
import { classify, createMarket, summarize } from '../src/market.js'

const now = Date.parse('2026-12-23T17:00:00Z')
const sample = (ticker: string, tngoLast: number, age = 0) => ({
  ticker,
  tngoLast,
  timestamp: new Date(now - age).toISOString(),
  prevDate: '2026-12-22',
  prevClose: 100,
})

test('SPY thresholds are inclusive and use unrounded values', () => {
  for (const base of [100, 432.13]) {
    assert.equal(classify(base * 0.992, base), 'neutral')
    assert.equal(classify(base * 1.008, base), 'neutral')
    assert.equal(classify(base * 0.99199, base), 'down')
    assert.equal(classify(base * 1.00801, base), 'up')
    assert.equal(classify(base, base), 'neutral')
  }
})

test('breadth excludes SPY, stale, unknown and incomplete rows and keeps no quotes', () => {
  const result = summarize(
    [
      sample('SPY', 101),
      sample('BRK-B', 104),
      sample('TSLA', 99),
      sample('AAPL', 100),
      sample('OTHER', 91),
      sample('NVDA', 93, 900000),
      { ...sample('MSFT', 98), prevDate: null },
      { ...sample('JPM', 99), prevClose: 0 },
      sample('AMZN', 101, -120000),
    ],
    now,
  )
  assert.deepEqual(result, {
    source: 'Tiingo',
    proxy: 'up',
    up: 1,
    down: 1,
    flat: 1,
    stale: 1,
    total: 24,
    checkedAt: new Date(now).toISOString(),
    expiresAt: new Date(now + 900000).toISOString(),
  })
  assert.equal(summarize([sample('SPY', 98, 900000)], now).proxy, 'stale')
  assert.equal(summarize([], now).proxy, 'unavailable')
  assert.equal(
    summarize([{ ...sample('SPY', 95), prevDate: '2026-12-23' }], now).proxy,
    'unavailable',
  )
  assert.throws(() => summarize([sample('SPY', 95), sample('SPY', 96)], now))
})

test('private market route is off by default and rate limited for the allowed device', async (t) => {
  const off = createApi()
  t.after(() => off.close())
  const url = '/v1/market'
  assert.equal((await off.inject({ url })).statusCode, 404)
  assert.throws(() => config({ TIINGO_DEVICE_IP: '127.0.0.1' }))
  assert.throws(() => config({ TIINGO_DEVICE_IP: '8.8.8.8', TINGO_API_KEY: 'test' }))
  const device = '192.168.1.15'
  const read = createMarket(
    'fixture',
    async (address, options) => {
      assert.equal(new URL(String(address)).hostname, 'api.tiingo.com')
      assert.equal(String(address).split('/').at(-1)?.split(',').length, 25)
      assert.equal(new Headers(options?.headers).get('Authorization'), 'Token fixture')
      assert.equal(options?.redirect, 'error')
      return Response.json([sample('SPY', 99)])
    },
    () => now,
  )
  const api = createApi(undefined, { device, read })
  t.after(() => api.close())
  assert.equal((await api.inject({ url, headers: { 'x-forwarded-for': device } })).statusCode, 404)
  const r = await api.inject({ url, remoteAddress: device })
  assert.equal(r.statusCode, 200)
  assert.equal(r.headers['cache-control'], 'private, no-store')
  assert.equal(r.json().proxy, 'down')
  assert.doesNotMatch(r.body, /fixture|prevClose|tngoLast/)
  const next = await api.inject({ url, remoteAddress: device })
  assert.equal(next.statusCode, 429)
  assert.equal(next.headers['retry-after'], '120')
})

test('provider failures never pass private error details to the app', async (t) => {
  const device = '127.0.0.1'
  const read = createMarket('fixture', async () => {
    throw new Error('private details')
  })
  const api = createApi(undefined, { device, read })
  t.after(() => api.close())
  const result = await api.inject({ url: '/v1/market', remoteAddress: device })
  assert.equal(result.statusCode, 503)
  assert.deepEqual(result.json(), { error: 'market_unavailable' })
})

test('the private summary respects the provider pause and resumes after the deadline', async (t) => {
  let time = now
  let calls = 0
  const device = '127.0.0.1'
  const read = createMarket(
    'fixture',
    async () => {
      calls++
      if (calls === 1)
        return new Response('private details', { status: 429, headers: { 'retry-after': '180' } })
      return Response.json([sample('SPY', 101), sample('AAPL', 99)])
    },
    () => time,
  )
  const api = createApi(undefined, { device, read })
  t.after(() => api.close())
  const request = () => api.inject({ url: '/v1/market', remoteAddress: device })
  const limit = await request()
  assert.equal(limit.statusCode, 429)
  assert.equal(limit.headers['retry-after'], '180')
  assert.doesNotMatch(limit.body, /private details|fixture/)
  time += 179_500
  assert.equal((await request()).headers['retry-after'], '1')
  assert.equal(calls, 1)
  time += 500
  const resumed = await request()
  assert.equal(calls, 2)
  assert.equal(resumed.statusCode, 200)
  assert.equal(resumed.json().down, 1)
  assert.equal(resumed.json().expiresAt, new Date(now + 900_000).toISOString())
})
