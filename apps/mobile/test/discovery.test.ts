import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Asset, Quote } from '../src/crypto'
import { coinMovers, displaySymbol, searchTicker } from '../src/discovery'
import type { Story } from '../src/news'

test('search resolves symbols, display names, aliases and the original market routes', () => {
  for (const [query, section, symbol] of [
    [' $btc ', 'Crypto', 'BTC'],
    ['ripple', 'Crypto', 'XRP'],
    ['Advanced Micro', 'USD', 'AMD'],
    ['Brk-b', 'USD', 'BRK.B'],
    ['shop', 'CAD', 'SHOP.TRT'],
    ['ry.trt', 'CAD', 'RY.TRT'],
    [' usd / cad ', 'FX', 'USDCAD'],
  ]) {
    const top = searchTicker(query, [], [], []).instruments[0]
    assert.equal(top.section, section)
    assert.equal(top.symbol, symbol)
  }
  assert.equal(displaySymbol('SHOP.TRT'), 'SHOP')
  assert.equal(displaySymbol('BRK.B'), 'BRK.B')
  assert.deepEqual(searchTicker(' / ', [], [], []), { instruments: [], headlines: [] })
})

test('pins break ties within a match level and never displace exact matches', () => {
  const results = searchTicker('V', ['vechain'], ['V', 'V'], []).instruments
  assert.deepEqual(
    results.slice(0, 2).map((i) => i.symbol),
    ['V', 'VET'],
  )
  assert.equal(results.filter((i) => i.symbol === 'V').length, 1)
  const pinned = searchTicker('a', ['aave'], ['AMD'], []).instruments
  assert.deepEqual(
    pinned.slice(0, 2).map((i) => i.symbol),
    ['AAVE', 'AMD'],
  )
  assert.equal(pinned[2].pinned, false)
})

test('headlines match names and tickers by word, newest first without duplicate URLs or IDs', () => {
  const story = (id: string, title: string, day: number): Story => ({
    id,
    title,
    source: 'CoinDesk',
    publishedAt: `2026-12-0${day}T00:00:00Z`,
    url: `https://www.coindesk.com/news/${id}`,
  })
  const old = story('one', 'A look at Ethereum', 1)
  const recent = story('two', 'Latest on $ETH', 2)
  const stories = [
    old,
    recent,
    { ...old, id: 'duplicate' },
    { ...recent, url: old.url },
    story('three', 'Tether and other assets', 3),
  ]
  for (const query of ['ETH', 'Ethereum', '$eth'])
    assert.deepEqual(searchTicker(query, [], [], stories).headlines, [recent, old])
  const classic = story('four', 'Ethereum Classic update', 4)
  const alias = story('five', 'New Ether proposal', 5)
  assert.deepEqual(searchTicker('ETH', [], [], [classic, alias]).headlines, [alias])
  assert.deepEqual(searchTicker('ETC', [], [], [classic, alias]).headlines, [classic])
  assert.deepEqual(searchTicker('look at', [], [], stories).headlines, [old])
  assert.deepEqual(searchTicker('No such asset', [], [], stories), {
    instruments: [],
    headlines: [],
  })
})

test('movers rank both sides using fresh changes and date coverage only from eligible quotes', () => {
  const now = Date.parse('2026-12-24T12:00:00Z')
  const prices = new Map<Asset, Quote>()
  const add = (id: Asset, change24h: number | null, seconds = 0) =>
    prices.set(id, {
      id,
      price: 1,
      week: [],
      change24h,
      updatedAt: new Date(now - seconds * 1000).toISOString(),
    })
  add('bitcoin', 0.01)
  add('ethereum', -1)
  add('solana', -3)
  add('ripple', 4, 899)
  add('litecoin', 0)
  add('tron', 100, 900)
  add('cosmos', null)
  const movers = coinMovers(prices, now)
  assert.equal(movers.eligible, 5)
  assert.equal(movers.flat, 1)
  assert.equal(movers.oldest, prices.get('ripple')?.updatedAt)
  assert.deepEqual(
    movers.gainers.map((q) => q.id),
    ['ripple', 'bitcoin'],
  )
  assert.deepEqual(
    movers.losers.map((q) => q.id),
    ['solana', 'ethereum'],
  )
  assert.deepEqual(coinMovers(prices, now + 900_000), {
    eligible: 0,
    flat: 0,
    oldest: null,
    gainers: [],
    losers: [],
  })
})
