import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  appendRevision,
  canResolve,
  createThesis,
  daysRemaining,
  decodeTheses,
  invalidateThesis,
  latestVersion,
  parseTargetPrice,
  resolveThesis,
  type ThesisDraft,
  thesisStats,
  unrealizedReturnPct,
  validThesisAsset,
} from '../src/theses'

const start = Date.parse('2026-12-01T15:00:00Z')
const dayMs = 86_400_000

const baseDraft: ThesisDraft = {
  assetKind: 'USD',
  assetId: 'AAPL',
  symbol: 'AAPL',
  currency: 'USD',
  direction: 'bullish',
  horizon: '30d',
  disclosure: 'long',
  summary: 'Services margin expansion supports higher operating income.',
  catalysts: 'Quarterly 10-Q release',
  invalidation: 'Gross margin drops below 44%',
  targetPrice: 220,
  entryPrice: 200,
  entryAt: '2026-12-01T14:55:00Z',
  entrySource: 'Finnhub',
}

test('theses validate catalog assets, anchor entry prices and append immutable versions', () => {
  assert.equal(validThesisAsset('coin', 'bitcoin'), true)
  assert.equal(validThesisAsset('USD', 'AAPL'), true)
  assert.equal(validThesisAsset('CAD', 'SHOP.TRT'), true)
  assert.equal(validThesisAsset('FX', 'USDCAD'), true)
  assert.equal(validThesisAsset('USD', 'UNKNOWN'), false)

  assert.equal(parseTargetPrice(''), null)
  assert.equal(parseTargetPrice('215.50'), 215.5)
  assert.equal(parseTargetPrice('-5'), 'invalid')
  assert.equal(parseTargetPrice('abc'), 'invalid')
  assert.equal(parseTargetPrice('215,50'), 215.5)

  const v1 = createThesis(baseDraft, 't-1', start)
  assert.equal(v1.versions.length, 1)
  assert.equal(v1.versions[0].version, 1)
  assert.equal(v1.resolveAt, '2026-12-31T15:00:00.000Z')
  assert.equal(daysRemaining(v1, start + 10 * dayMs), 20)
  assert.equal(unrealizedReturnPct(v1, 210), 5)

  const v2 = appendRevision(
    v1,
    {
      summary: 'Services growth remains above double digits heading into Q1.',
      catalysts: 'Q1 earnings',
      invalidation: 'Services revenue slows under 8% YoY',
      targetPrice: 225,
      note: 'Updated after supply-chain update',
    },
    start + 5 * dayMs,
  )
  assert.equal(v2.versions.length, 2)
  assert.equal(v2.versions[0].summary, baseDraft.summary)
  assert.equal(v2.versions[0].targetPrice, 220)
  assert.equal(latestVersion(v2).version, 2)
  assert.equal(latestVersion(v2).targetPrice, 225)
  assert.throws(() =>
    appendRevision(
      v2,
      { summary: 'Valid length summary', invalidation: 'Drops 20%', note: 'no' },
      start + 6 * dayMs,
    ),
  )
})

test('deterministic resolution evaluates target prices, directional ±0.8% bands and invalidation', () => {
  const targetBull = createThesis(baseDraft, 't-bull', start)
  assert.equal(canResolve(targetBull, start + 29 * dayMs), false)
  assert.equal(canResolve(targetBull, start + 30 * dayMs), true)
  assert.throws(() => resolveThesis(targetBull, 230, '2026-12-20T15:00:00Z', start + 20 * dayMs))

  const hit = resolveThesis(targetBull, 220, '2026-12-31T16:00:00Z', start + 30 * dayMs)
  assert.equal(hit.resolution?.outcome, 'hit')
  assert.equal(hit.resolution?.returnPct, 10)
  assert.throws(() =>
    appendRevision(
      hit,
      { summary: 'Try to edit resolved', invalidation: 'Still invalid', note: 'after the fact' },
      start + 31 * dayMs,
    ),
  )

  const dirBear = createThesis(
    { ...baseDraft, direction: 'bearish', targetPrice: null, horizon: '7d' },
    't-bear',
    start,
  )
  // Exactly -0.8% stays inside neutral band -> bearish misses.
  const missedBear = resolveThesis(dirBear, 198.4, '2026-12-08T16:00:00Z', start + 7 * dayMs)
  assert.equal(missedBear.resolution?.outcome, 'missed')
  const hitBear = resolveThesis(dirBear, 198.0, '2026-12-08T16:00:00Z', start + 7 * dayMs)
  assert.equal(hitBear.resolution?.outcome, 'hit')

  const neutral = createThesis(
    { ...baseDraft, direction: 'neutral', targetPrice: null, horizon: '7d' },
    't-neutral',
    start,
  )
  assert.equal(
    resolveThesis(neutral, 201.6, '2026-12-08T16:00:00Z', start + 7 * dayMs).resolution?.outcome,
    'hit',
  )

  const invalidated = invalidateThesis(
    targetBull,
    185,
    '2026-12-12T15:00:00Z',
    'Margin guidance cut',
    start + 11 * dayMs,
  )
  assert.equal(invalidated.resolution?.outcome, 'invalidated')
  assert.equal(invalidated.resolution?.returnPct, -7.5)
})

test('accountability calibration includes hidden losers and storage rejects malformed payloads', () => {
  const hit = resolveThesis(
    createThesis(baseDraft, 'a', start),
    224,
    '2026-12-31T16:00:00Z',
    start + 30 * dayMs,
  )
  const hiddenMiss = {
    ...resolveThesis(
      createThesis(baseDraft, 'b', start),
      190,
      '2026-12-31T16:00:00Z',
      start + 30 * dayMs,
    ),
    hidden: true,
  }
  const active = createThesis(
    { ...baseDraft, assetKind: 'coin', assetId: 'bitcoin', symbol: 'BTC' },
    'c',
    start,
  )
  const stats = thesisStats([hit, hiddenMiss, active])
  assert.equal(stats.total, 3)
  assert.equal(stats.active, 1)
  assert.equal(stats.resolved, 2)
  assert.equal(stats.hits, 1)
  assert.equal(stats.misses, 1)
  assert.equal(stats.hidden, 1)
  assert.equal(stats.hitRatePct, 50)

  const roundTrip = decodeTheses(JSON.stringify([hit, hiddenMiss, active]))
  assert.equal(roundTrip.length, 3)
  assert.equal(decodeTheses(null).length, 0)
  assert.throws(() => decodeTheses('[{"id":"x","assetKind":"USD","assetId":"FAKE"}]'))
})
