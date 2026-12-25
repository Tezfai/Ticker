import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  type Feed,
  importanceLabel,
  latestFeed,
  loadEvent,
  loadSecurityEvents,
  rankFeed,
} from '../src/feed'

const item = (id: string, symbol: string, importance: number, filedAt: string) => ({
  id,
  symbol,
  importance,
  filedAt,
  company: symbol,
  form: '8-K',
  title: 'Fixture',
  url: 'https://www.sec.gov/Archives/fixture',
})
const feed: Feed = {
  source: 'SEC EDGAR',
  checkedAt: '2026-12-23T12:00:00.000Z',
  windowDays: 120,
  unavailable: [],
  items: [
    item('a', 'KO', 1, '2026-12-23T10:00:00.000Z'),
    item('b', 'AAPL', 1, '2026-12-22T10:00:00.000Z'),
    item('c', 'MSFT', 3, '2026-12-21T10:00:00.000Z'),
    item('d', 'AAPL', 3, '2026-08-30T10:00:00.000Z'),
  ],
}
const ids = (list: { id: string }[]) => list.map((f) => f.id).join('')

test('home ranking combines follows, importance and freshness and explains itself', () => {
  assert.equal(ids(rankFeed(feed, [], [])), 'cabd')
  const ranked = rankFeed(feed, ['AAPL'], [])
  assert.equal(ids(ranked), 'bcda')
  assert.deepEqual(ranked[0].reasons, ['follow 30', 'importance 10', 'freshness 39'])
})
test('muted companies disappear from both views and latest stays chronological', () => {
  assert.equal(ids(latestFeed(feed, [])), 'abcd')
  assert.equal(ids(latestFeed(feed, ['AAPL'])), 'ac')
  assert.equal(ids(rankFeed(feed, ['AAPL'], ['AAPL'])), 'ca')
})

test('importance labels and event loaders sanitize SEC URLs and reaction data', async () => {
  assert.equal(importanceLabel(3), 'High impact')
  assert.equal(importanceLabel(2), 'Material')
  assert.equal(importanceLabel(1), 'Filing')

  const originalFetch = globalThis.fetch
  try {
    globalThis.fetch = (async (input: string | URL | Request) => {
      const url = String(input)
      if (url.includes('/v1/events/')) {
        return Response.json({
          source: 'SEC EDGAR',
          checkedAt: '2026-12-23T12:00:00.000Z',
          event: {
            ...item('0000000001-26-000004', 'AAPL', 3, '2026-12-22T21:30:40.000Z'),
            revisions: [
              {
                id: '0000000001-26-000004',
                form: '8-K',
                title: 'Financial results',
                filedAt: '2026-12-22T21:30:40.000Z',
                reportDate: '2026-12-22',
                amended: false,
                itemLabels: ['Item 2.02 · Financial results'],
                url: 'https://www.sec.gov/Archives/edgar/data/320193/results.htm',
                indexUrl: 'https://www.sec.gov/Archives/edgar/data/320193/index.htm',
              },
              {
                id: 'bad',
                form: '8-K',
                title: 'Bad host',
                filedAt: '2026-12-22T21:30:40.000Z',
                reportDate: null,
                amended: false,
                itemLabels: [],
                url: 'https://evil.example/phish.htm',
                indexUrl: 'https://evil.example/index.htm',
              },
            ],
          },
          related: [
            item('0000000001-26-000003', 'AAPL', 2, '2026-12-10T12:00:00.000Z'),
            { ...item('bad-related', 'AAPL', 1, '2026-12-09T12:00:00.000Z'), url: 'http://evil' },
          ],
          reaction: {
            source: 'Alpha Vantage',
            beforeDate: '2026-12-21',
            beforeClose: 200,
            afterDate: '2026-12-22',
            afterClose: 210,
            changePct: 5,
          },
        })
      }
      return Response.json({
        source: 'SEC EDGAR',
        checkedAt: '2026-12-23T12:00:00.000Z',
        symbol: 'AAPL',
        unavailable: false,
        items: [item('0000000001-26-000004', 'AAPL', 3, '2026-12-22T21:30:40.000Z')],
      })
    }) as typeof fetch

    const detail = await loadEvent(
      'http://127.0.0.1:3100',
      '0000000001-26-000004',
      new AbortController().signal,
    )
    assert.equal(detail.event.revisions?.length, 1)
    assert.equal(detail.related.length, 1)
    assert.equal(detail.reaction?.changePct, 5)

    const sec = await loadSecurityEvents(
      'http://127.0.0.1:3100',
      'AAPL',
      new AbortController().signal,
    )
    assert.equal(sec.items.length, 1)
    assert.equal(sec.symbol, 'AAPL')
  } finally {
    globalThis.fetch = originalFetch
  }
})
