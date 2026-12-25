import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  parseCommunitySummary,
  parseFactCheckResponse,
  parseResearchResponse,
  parseThesisCheck,
  topicContext,
} from '../src/analyst'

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

  const comm = parseCommunitySummary({
    runId: 'run-3',
    asOf: '2026-12-25T10:00:00Z',
    engine: 'openai',
    model: 'gpt-4.1-mini',
    cached: false,
    latencyMs: 950,
    sourceSetHash: 'h1',
    subject: { kind: 'stock', id: 'AAPL', label: 'AAPL (Apple)' },
    commentCount: 2,
    participantCount: 2,
    overview: 'Debate on margins.',
    bullishCase: [{ point: 'Margins strong', authors: ['alice'], citationIds: ['C1', 'BAD'] }],
    bearishCase: [{ point: 'Multiple high', authors: ['bob'], citationIds: [] }],
    contestedClaims: [
      { claim: 'Margin > 45%', status: 'Supported', authors: ['alice'], citationIds: ['C1'] },
    ],
    unansweredQuestions: ['Next quarter CapEx?'],
    citations: [{ id: 'C1', label: 'SEC 10-K', source: 'SEC EDGAR', asOf: '2026-11-01' }],
    disclaimer: 'Not advice.',
  })
  assert.deepEqual(comm.bullishCase[0].citationIds, ['C1'])
  assert.equal(comm.contestedClaims.length, 1)

  const thesis = parseThesisCheck({
    runId: 'run-4',
    asOf: '2026-12-25T10:00:00Z',
    engine: 'openai',
    model: 'gpt-4.1-mini',
    cached: false,
    latencyMs: 1100,
    sourceSetHash: 'h2',
    verdict: 'supports',
    invalidationStatus: 'intact',
    summary: 'Thesis remains supported.',
    signals: [
      { stance: 'supports', text: 'Valid cited signal', isNew: true, citationIds: ['C1', 'BAD'] },
      { stance: 'weakens', text: 'Uncited signal must drop', isNew: false, citationIds: ['BAD'] },
    ],
    calculations: [
      { label: 'Move vs. entry', value: '+8.50%', detail: '$200 -> $217', citationId: 'C1' },
    ],
    citations: [{ id: 'C1', label: 'Quote', source: 'Finnhub', asOf: '2026-12-25T09:59:00Z' }],
    watchNext: ['Next 10-Q'],
  })
  assert.equal(thesis.signals.length, 1)
  assert.deepEqual(thesis.signals[0].citationIds, ['C1'])
})
