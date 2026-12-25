import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  type Comment,
  disclosureLabels,
  disclosureOptions,
  eventTopic,
  hideAuthor,
  removeComment,
  stockTopic,
  updateReaction,
  validTopic,
} from '../src/community'
import {
  assets,
  changeText,
  coinSearch,
  ids,
  oldestQuoteAt,
  priceText,
  type Quote,
  stalePrice,
} from '../src/crypto'
import { decodeHoldings, formatCents, positionCents, totalCents, validUnits } from '../src/holdings'
import { parseNews } from '../src/news'

test('catalog covers 50 choices with unambiguous symbols and tiny USD quotes', () => {
  assert.equal(ids.length, 50)
  assert.equal(new Set(ids.map((id) => assets[id].symbol.toUpperCase())).size, 50)
  assert.deepEqual(coinSearch(' doge '), ['dogecoin'])
  assert.ok(coinSearch('bitcOin').includes('bitcoin'))
  assert.equal(coinSearch('unknown').length, 0)
  assert.equal(priceText(0.00000345678), '$0.0000034568')
  assert.equal(changeText(null), 'Unavailable')
  assert.equal(changeText(0.001), '+<0.01%')
})
test('manual quantities are exact to cents including half cents and scientific notation', () => {
  assert.equal(positionCents('0.5', 82345.79), 4117290n)
  assert.equal(positionCents('10000000', 1.29e-7), 129n)
  assert.equal(positionCents('0.1', 0.15), 2n)
  assert.equal(
    formatCents(positionCents('999999999999999', 100000)),
    '$99,999,999,999,999,900,000.00',
  )
  assert.equal(formatCents(8n), '$0.08')
  for (const s of ['0', '-1', '1e3', '0.0000000000001', '1,000', '1.1.2', 'NaN'])
    assert.equal(validUnits(s), false)
  assert.deepEqual(decodeHoldings(null), {})
  assert.throws(() => decodeHoldings('{"doge":"100"}'))
  assert.throws(() => decodeHoldings('{"bitcoin":1}'))
})
test('price timestamp is the oldest among the selected coins with quotes', () => {
  const btc: Quote = {
    id: 'bitcoin',
    price: 2,
    week: [],
    change24h: null,
    updatedAt: '2026-12-23T12:00:00Z',
  }
  const eth: Quote = { ...btc, id: 'ethereum', updatedAt: '2026-12-23T11:59:00Z' }
  const prices = new Map([
    [btc.id, btc],
    [eth.id, eth],
  ])
  assert.equal(oldestQuoteAt(['bitcoin', 'ethereum'], prices), eth.updatedAt)
  assert.equal(oldestQuoteAt(['bitcoin', 'solana'], prices), btc.updatedAt)
  assert.equal(oldestQuoteAt(['solana'], prices), null)
})
test('total stays unavailable with missing or stale prices', () => {
  const now = Date.now()
  const q: Quote = {
    id: 'bitcoin',
    price: 25.25,
    change24h: null,
    week: [],
    updatedAt: new Date(now).toISOString(),
  }
  const prices = new Map([[q.id, q]])
  assert.equal(totalCents({ bitcoin: '2.1' }, prices, now), 5303n)
  assert.equal(totalCents({ bitcoin: '1', solana: '1' }, prices, now), null)
  assert.equal(stalePrice(q, now + 899999), false)
  assert.equal(totalCents({ bitcoin: '1' }, prices, now + 900000), null)
})
test('mobile rejects spoofed news origins and malformed discussion IDs', () => {
  const time = Date.now()
  const checkedAt = new Date(time).toISOString()
  const article = {
    id: 'a'.repeat(64),
    source: 'CoinDesk',
    url: 'https://www.coindesk.com/news/example',
    title: 'Example',
    publishedAt: checkedAt,
  }
  const data = { items: [article], unavailable: [], checkedAt }
  assert.equal(parseNews(data, time).items.length, 1)
  for (const change of [
    { id: 'x' },
    { url: 'https://www.coindesk.com.evil.example/path' },
    { url: 'javascript:alert(1)' },
    { url: 'https://user@www.coindesk.com/read' },
  ])
    assert.throws(() => parseNews({ ...data, items: [{ ...article, ...change }] }, time))
})

test('F-06 community topics, disclosures, threaded reactions and author blocking stay consistent', () => {
  assert.equal(stockTopic('aapl'), 'stock:AAPL')
  assert.equal(eventTopic('0000320193-26-000004'), 'event:0000320193-26-000004')
  for (const ok of [
    'coin:bitcoin',
    `news:${'a'.repeat(64)}`,
    'stock:AAPL',
    'stock:SHOP.TRT',
    'stock:BRK.B',
    'event:0000320193-26-000004',
  ])
    assert.equal(validTopic(ok), true)
  for (const bad of ['stock:bad lower', 'event:short', 'user:123', 'coin:'])
    assert.equal(validTopic(bad), false)
  assert.deepEqual(disclosureOptions, ['undisclosed', 'long', 'short', 'none'])
  assert.equal(disclosureLabels.long, 'Long')

  const reply: Comment = {
    id: 2,
    username: 'beta',
    body: 'Reply',
    created_at: '2026-12-24T12:05:00Z',
    mine: false,
    ups: 0,
    downs: 0,
    stars: 0,
    reaction: null,
    disclosure: 'none',
    parent_id: 1,
  }
  const root: Comment = {
    id: 1,
    username: 'alpha',
    body: 'Parent',
    created_at: '2026-12-24T12:00:00Z',
    mine: false,
    ups: 1,
    downs: 0,
    stars: 0,
    reaction: 'up',
    disclosure: 'long',
    replies: [reply],
  }

  const reacted = updateReaction([root], 2, 'star')
  assert.equal(reacted[0].ups, 1)
  assert.equal(reacted[0].replies?.[0].stars, 1)
  assert.equal(reacted[0].replies?.[0].reaction, 'star')

  const swapped = updateReaction(reacted, 1, 'down')
  assert.equal(swapped[0].ups, 0)
  assert.equal(swapped[0].downs, 1)

  const removedReply = removeComment([root], 2)
  assert.equal(removedReply[0].replies?.length, 0)

  const blockedBeta = hideAuthor([root], 'beta')
  assert.equal(blockedBeta.length, 1)
  assert.equal(blockedBeta[0].replies?.length, 0)

  const blockedAlpha = hideAuthor([root], 'alpha')
  assert.equal(blockedAlpha.length, 0)
})
