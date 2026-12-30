import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  briefing,
  decodeSaved,
  type Entry,
  mentions,
  needsFilings,
  savedLimit,
  toggleSaved,
} from '../src/briefing'
import type { Filing } from '../src/feed'
import type { Story } from '../src/news'

const story: Story = {
  id: 'a'.repeat(64),
  source: 'CoinDesk',
  url: 'https://www.coindesk.com/test/story',
  title: 'Bitcoin update',
  publishedAt: '2026-12-22T15:00:00Z',
}
const filing: Filing = {
  id: '0000000001-26-000001',
  form: '8-K',
  company: 'Apple',
  title: 'Financial results',
  filedAt: '2026-12-22T16:00:00Z',
  url: 'https://www.sec.gov/Archives/fixture',
  symbol: 'AAPL',
  importance: 3,
}
const now = Date.parse('2026-12-22T18:00:00Z')

test('headline matching uses names, uppercase symbols and cashtags with word boundaries', () => {
  assert.deepEqual(mentions('Bitcoin and $btc rise as Ether catches ETH bids'), [
    'bitcoin',
    'ethereum',
  ])
  assert.deepEqual(mentions('Bitcoin Cash and Ethereum Classic'), [
    'bitcoin-cash',
    'ethereum-classic',
  ])
  assert.deepEqual(mentions('Tether stable as prices near a record. LINK to details.'), ['tether'])
  assert.deepEqual(mentions('$LINK, $near, SOL and Ripple'), [
    'chainlink',
    'near',
    'solana',
    'ripple',
  ])
  assert.deepEqual(mentions('SOLUTION: another SOL-based project'), ['solana'])
})
test('SEC requests and update warnings apply only to Filings or Following with US pins', () => {
  assert.equal(needsFilings('Filings', []), true)
  assert.equal(needsFilings('Following', ['SHOP.TRT', 'USDCAD']), false)
  assert.equal(needsFilings('Following', ['SHOP.TRT', 'AAPL']), true)
  assert.equal(needsFilings('Latest', ['AAPL']), false)
  assert.equal(needsFilings('Saved', ['AAPL']), false)
})
test('Following merges only relevant pins in event time order, honors mutes and preserves source arrays', () => {
  const stories = [story, { ...story, id: 'b'.repeat(64), title: 'No named coins' }]
  const filings = [{ ...filing, symbol: 'NVDA', id: '0000000002-26-000001' }, filing]
  assert.deepEqual(briefing('Following', stories, filings, ['bitcoin'], ['AAPL'], [], []), [
    filing,
    story,
  ])
  assert.deepEqual(briefing('Following', stories, filings, [], ['AAPL'], ['AAPL'], []), [])
  assert.deepEqual(briefing('Filings', stories, filings, [], [], ['NVDA'], []), [filing])
  assert.deepEqual(briefing('Latest', stories, filings, [], [], [], []), stories)
  assert.equal(filings[0].symbol, 'NVDA')
})
test('bookmarks are bounded, stripped of unrelated fields, and reopen after the feeds rotate', () => {
  const full = { ...story, body: 'omitted' }
  const items = toggleSaved(toggleSaved([], full), { ...filing, revisions: [] })
  const restored = decodeSaved(JSON.stringify(items), now)
  assert.deepEqual(briefing('Saved', [], [], [], [], [], restored), [filing, story])
  assert.deepEqual(toggleSaved(restored, story), [filing])
  assert.deepEqual(decodeSaved(null, now), [])
  const filled: Entry[] = Array.from({ length: savedLimit }, (_, i) => ({
    ...story,
    id: i.toString(16).padStart(64, '0'),
  }))
  assert.throws(() => toggleSaved(filled, filing))
  assert.equal(toggleSaved(filled, filled[0]).length, savedLimit - 1)
})
test('bookmarks revalidate publisher URLs, market symbols and SEC accessions', () => {
  for (const item of [
    { ...story, url: 'https://www.coindesk.com.invalid/story' },
    { ...filing, id: 'bad' },
    { ...filing, symbol: 'missing' },
    { ...filing, url: 'https://example.org/Archives/' },
    null,
  ]) {
    assert.throws(() => decodeSaved(JSON.stringify([item]), now))
  }
})
