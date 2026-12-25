import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseFactCheckResponse, parseResearchResponse, topicContext } from '../src/analyst'

test('mobile analyst parsers sanitize citation URLs and drop uncited factual claims', () => {
  const research = parseResearchResponse({
    runId: 'run-1',
    asOf: '2026-12-24T18:00:00Z',
    engine: 'deterministic',
    model: 'ticker-evidence-v1',
    cached: false,
    latencyMs: 3,
    sourceSetHash: 'abc123',
    subject: { kind: 'stock', id: 'AAPL', label: 'AAPL (Apple)' },
    summary: 'Audited summary.',
    citations: [
      {
        id: 'C1',
        label: 'SEC 10-K',
        source: 'SEC EDGAR',
        asOf: '2026-11-01',
        url: 'https://www.sec.gov/Archives/edgar/data/320193/test-index.htm',
      },
      {
        id: 'C2',
        label: 'Unsafe link',
        source: 'Other',
        asOf: '2026-11-01',
        url: 'javascript:alert(1)',
      },
    ],
    calculations: [{ label: 'Revenue', value: '$400.0B', detail: '+5% YoY', citationId: 'C1' }],
    claims: [
      { type: 'fact', text: 'Valid cited fact', citationIds: ['C1', 'C99'] },
      { type: 'fact', text: 'Uncited fact should drop', citationIds: ['C99'] },
      { type: 'forecast', text: 'Forecast claim', citationIds: [], assumptions: ['5% growth'] },
    ],
    uncertainties: ['Sample note'],
  })

  assert.equal(research.citations[0].url?.startsWith('https://'), true)
  assert.equal(research.citations[1].url, undefined)
  assert.equal(research.claims.length, 2)
  assert.deepEqual(research.claims[0].citationIds, ['C1'])
  assert.equal(research.claims[1].type, 'forecast')

  const check = parseFactCheckResponse({
    runId: 'run-2',
    asOf: '2026-12-24T18:00:00Z',
    engine: 'deterministic',
    model: 'ticker-factcheck-v1',
    cached: true,
    latencyMs: 1,
    sourceSetHash: 'abc123',
    verdict: 'supported',
    explanation: 'Matches audited 10-K.',
    evidence: [],
    citations: [],
  })
  assert.equal(check.verdict, 'supported')
  assert.equal(check.cached, true)

  assert.deepEqual(topicContext('stock:AAPL'), { symbol: 'AAPL' })
  assert.deepEqual(topicContext('coin:bitcoin'), { assetId: 'bitcoin' })
  assert.deepEqual(topicContext('event:0000320193-26-000004'), { eventId: '0000320193-26-000004' })
  assert.deepEqual(topicContext('news:abcdef'), {})
})
