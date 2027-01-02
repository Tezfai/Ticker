import assert from 'node:assert/strict'
import test from 'node:test'
import {
  createAlertRule,
  decodeAlertStore,
  distanceToTargetPct,
  evaluateAlerts,
  formatAlertCondition,
  maxAlertRules,
  parseThreshold,
  rearmAlertRule,
  unreadAlertCount,
  validateAlertDraft,
} from '../src/alerts'
import type { Asset, Quote } from '../src/crypto'
import type { Filing } from '../src/feed'
import type { MarketPrice } from '../src/market'

const now = Date.parse('2026-12-25T15:00:00Z')
const freshCoinAt = '2026-12-25T14:55:00Z'
const staleCoinAt = '2026-12-25T14:30:00Z' // > 15 min stale
const freshMarketAt = '2026-12-25T14:50:00Z'
const staleMarketAt = '2026-12-10T14:50:00Z' // > 7 days stale

const sampleFiling = (overrides: Partial<Filing> = {}): Filing => ({
  id: '0000320193-26-000101',
  symbol: 'AAPL',
  company: 'Apple Inc.',
  form: '8-K',
  title: 'Results of Operations and Financial Condition',
  importance: 3,
  filedAt: '2026-12-25T14:30:00Z',
  url: 'https://www.sec.gov/Archives/edgar/data/320193/000032019326000101/doc.htm',
  ...overrides,
})

test('parseThreshold cleans currency formatting and rejects non-positive inputs', () => {
  assert.equal(parseThreshold('$250.50'), 250.5)
  assert.equal(parseThreshold(' 1,234.56 '), 1234.56)
  assert.equal(parseThreshold(''), null)
  assert.equal(parseThreshold('0'), 'invalid')
  assert.equal(parseThreshold('-10'), 'invalid')
  assert.equal(parseThreshold('abc'), 'invalid')
  assert.equal(parseThreshold('3,50'), 3.5)
  assert.equal(parseThreshold('1,500'), 'invalid')
})

test('validateAlertDraft rejects unknown assets, non-USD SEC alerts, duplicates, and cap overflow', () => {
  assert.equal(
    validateAlertDraft(
      {
        assetKind: 'USD',
        assetId: 'NOPE',
        symbol: 'NOPE',
        currency: 'USD',
        kind: 'price_above',
        threshold: 100,
      },
      [],
    ),
    'Unknown asset.',
  )

  assert.equal(
    validateAlertDraft(
      {
        assetKind: 'coin',
        assetId: 'bitcoin',
        symbol: 'BTC',
        currency: 'USD',
        kind: 'sec_filing',
        threshold: null,
        highImpactOnly: true,
      },
      [],
    ),
    'SEC filing alerts are only available for US stocks.',
  )

  const rule = createAlertRule(
    {
      assetKind: 'USD',
      assetId: 'AAPL',
      symbol: 'AAPL',
      currency: 'USD',
      kind: 'price_above',
      threshold: 250,
    },
    'r-1',
    now,
  )
  assert.equal(
    validateAlertDraft(
      {
        assetKind: 'USD',
        assetId: 'AAPL',
        symbol: 'AAPL',
        currency: 'USD',
        kind: 'price_above',
        threshold: 250,
      },
      [rule],
    ),
    'An identical active price alert already exists.',
  )

  const fullRules = Array.from({ length: maxAlertRules }, (_, i) =>
    createAlertRule(
      {
        assetKind: 'USD',
        assetId: 'AAPL',
        symbol: 'AAPL',
        currency: 'USD',
        kind: 'price_above',
        threshold: 200 + i,
      },
      `r-${i}`,
      now,
    ),
  )
  assert.ok(
    validateAlertDraft(
      {
        assetKind: 'coin',
        assetId: 'bitcoin',
        symbol: 'BTC',
        currency: 'USD',
        kind: 'price_above',
        threshold: 120000,
      },
      fullRules,
    )?.includes(String(maxAlertRules)),
  )
})

test('price alerts fire once on fresh crossings, ignore stale quotes, and support re-arming', () => {
  const btcRule = createAlertRule(
    {
      assetKind: 'coin',
      assetId: 'bitcoin',
      symbol: 'BTC',
      currency: 'USD',
      kind: 'price_above',
      threshold: 100000,
    },
    'btc-1',
    now - 60_000,
  )
  const aaplRule = createAlertRule(
    {
      assetKind: 'USD',
      assetId: 'AAPL',
      symbol: 'AAPL',
      currency: 'USD',
      kind: 'price_below',
      threshold: 210,
    },
    'aapl-1',
    now - 60_000,
  )

  // Stale quotes must never trigger alerts.
  const staleRun = evaluateAlerts(
    [btcRule, aaplRule],
    [],
    {
      coinPrices: new Map<Asset, Quote>([
        [
          'bitcoin',
          { id: 'bitcoin', price: 105000, change24h: 2, week: [], updatedAt: staleCoinAt },
        ],
      ]),
      marketPrices: {
        USD: new Map<string, MarketPrice>([
          ['AAPL', { symbol: 'AAPL', price: 200, at: staleMarketAt, change: -2 }],
        ]),
      },
    },
    now,
  )
  assert.equal(staleRun.changed, false)
  assert.equal(staleRun.newlyTriggered.length, 0)

  // Fresh quotes trigger both rules once and auto-disable them.
  const freshSnapshot = {
    coinPrices: new Map<Asset, Quote>([
      [
        'bitcoin',
        { id: 'bitcoin', price: 101250, change24h: 3.1, week: [], updatedAt: freshCoinAt },
      ],
    ]),
    marketPrices: {
      USD: new Map<string, MarketPrice>([
        ['AAPL', { symbol: 'AAPL', price: 208.5, at: freshMarketAt, change: -1.4 }],
      ]),
    },
  }
  const firstRun = evaluateAlerts([btcRule, aaplRule], [], freshSnapshot, now)
  assert.equal(firstRun.changed, true)
  assert.equal(firstRun.newlyTriggered.length, 2)
  assert.equal(unreadAlertCount(firstRun.deliveries), 2)
  assert.equal(firstRun.rules[0].enabled, false)
  assert.equal(firstRun.rules[1].enabled, false)

  // Repeated evaluation is strictly idempotent.
  const secondRun = evaluateAlerts(firstRun.rules, firstRun.deliveries, freshSnapshot, now + 5000)
  assert.equal(secondRun.changed, false)
  assert.equal(secondRun.deliveries.length, 2)

  // Re-arming increments rearmedCount and allows a fresh delivery on next crossing.
  const rearmed = [rearmAlertRule(firstRun.rules[0]), firstRun.rules[1]]
  assert.equal(rearmed[0].enabled, true)
  assert.equal(rearmed[0].rearmedCount, 1)
  const thirdRun = evaluateAlerts(rearmed, firstRun.deliveries, freshSnapshot, now + 10_000)
  assert.equal(thirdRun.changed, true)
  assert.equal(thirdRun.newlyTriggered.length, 1)
  assert.equal(thirdRun.deliveries.length, 3)
  assert.notEqual(thirdRun.newlyTriggered[0].deliveryKey, firstRun.deliveries[0].deliveryKey)
})

test('SEC filing alerts only trigger on new filings after createdAt, respect highImpactOnly, and stay enabled', () => {
  const createdMs = Date.parse('2026-12-25T14:00:00Z')
  const rule = createAlertRule(
    {
      assetKind: 'USD',
      assetId: 'AAPL',
      symbol: 'AAPL',
      currency: 'USD',
      kind: 'sec_filing',
      threshold: null,
      highImpactOnly: true,
    },
    'sec-1',
    createdMs,
  )

  const oldFiling = sampleFiling({
    id: '0000320193-26-000090',
    filedAt: '2026-12-25T13:59:00Z',
    importance: 3,
  })
  const lowImpactNew = sampleFiling({
    id: '0000320193-26-000095',
    filedAt: '2026-12-25T14:15:00Z',
    form: '8-K',
    importance: 1,
  })
  const highImpactNew = sampleFiling({
    id: '0000320193-26-000101',
    filedAt: '2026-12-25T14:30:00Z',
    form: '10-Q',
    importance: 3,
  })

  const run1 = evaluateAlerts(
    [rule],
    [],
    { filings: [oldFiling, lowImpactNew, highImpactNew] },
    now,
  )
  assert.equal(run1.changed, true)
  assert.equal(run1.newlyTriggered.length, 1)
  assert.equal(run1.newlyTriggered[0].eventId, highImpactNew.id)
  assert.equal(run1.rules[0].enabled, true)

  // Re-evaluating with the same filing set does not duplicate delivery.
  const run2 = evaluateAlerts(
    run1.rules,
    run1.deliveries,
    { filings: [oldFiling, lowImpactNew, highImpactNew] },
    now + 60_000,
  )
  assert.equal(run2.changed, false)
  assert.equal(run2.deliveries.length, 1)
})

test('distanceToTargetPct, formatting, and decodeAlertStore handle edge cases cleanly', () => {
  assert.equal(Math.round((distanceToTargetPct(200, 220) ?? 0) * 100) / 100, 10)
  assert.equal(distanceToTargetPct(0, 220), null)
  assert.equal(distanceToTargetPct(null, 220), null)

  const fxRule = createAlertRule(
    {
      assetKind: 'FX',
      assetId: 'USDCAD',
      symbol: 'USD/CAD',
      currency: 'CAD',
      kind: 'price_below',
      threshold: 1.35,
    },
    'fx-1',
    now,
  )
  assert.equal(formatAlertCondition(fxRule), 'Price ≤ 1.3500 CAD')

  const badPayload = JSON.stringify({
    rules: [
      fxRule,
      { ...fxRule, id: 'bad-asset', assetId: 'UNKNOWN' },
      { ...fxRule, id: 'bad-threshold', threshold: -2 },
    ],
    deliveries: [
      {
        id: 'd1',
        deliveryKey: 'price:fx-1:price_below:1.35:0',
        ruleId: 'fx-1',
        assetKind: 'FX',
        assetId: 'USDCAD',
        symbol: 'USD/CAD',
        title: 'USD/CAD reached 1.3500 CAD',
        detail: 'Fresh Bank of Canada rate crossed alert.',
        triggeredAt: new Date(now).toISOString(),
        read: false,
      },
      {
        id: 'd1-dup',
        deliveryKey: 'price:fx-1:price_below:1.35:0',
        ruleId: 'fx-1',
        assetKind: 'FX',
        assetId: 'USDCAD',
        symbol: 'USD/CAD',
        title: 'Duplicate key must drop',
        detail: 'Duplicate',
        triggeredAt: new Date(now).toISOString(),
        read: false,
      },
      {
        id: 'd-bad-event',
        deliveryKey: 'filing:bad:event',
        ruleId: 'fx-1',
        assetKind: 'USD',
        assetId: 'AAPL',
        symbol: 'AAPL',
        title: 'Bad accession',
        detail: 'Should drop',
        triggeredAt: new Date(now).toISOString(),
        read: false,
        eventId: 'not-an-accession',
      },
    ],
  })
  const decoded = decodeAlertStore(badPayload)
  assert.equal(decoded.rules.length, 1)
  assert.equal(decoded.deliveries.length, 1)
  assert.equal(decoded.deliveries[0].id, 'd1')
  assert.deepEqual(decodeAlertStore('not json'), { rules: [], deliveries: [] })
})
