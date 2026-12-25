import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createApi } from '../src/app.js'
import { createNews, parseNews } from '../src/news.js'

const now = Date.parse('2026-12-23T12:00:00Z')
const item = (url: string) =>
  `<item><title><![CDATA[Headline & test]]></title><link>${url}</link><pubDate>Wed, 23 Dec 2026 11:00:00 GMT</pubDate><description>excluded</description></item>`
const page = (items: string) => `<rss><channel>${items}</channel></rss>`

test('RSS uses publisher HTTPS links and stable story IDs, excludes bodies and rejects DTDs', () => {
  const url = 'https://www.coindesk.com/story/test'
  const rows = parseNews(
    page(
      item(`${url}?tracking=on`) +
        item('https://fake.example/title') +
        item('http://www.coindesk.com/test'),
    ),
    'CoinDesk',
    now,
  )
  assert.equal(rows.length, 1)
  assert.equal(rows[0].title, 'Headline & test')
  assert.equal(rows[0].url, url)
  assert.equal(rows[0].id, parseNews(page(item(url)), 'CoinDesk', now)[0].id)
  assert.ok(!JSON.stringify(rows).includes('excluded'))
  assert.throws(() => parseNews(`<!DOCTYPE rss>${page(item(url))}`, 'CoinDesk', now))
})
test('news coalesces requests, removes duplicate links and limits stale fallback to an hour', async (t) => {
  let time = now,
    calls = 0
  const story = item('https://cointelegraph.com/news/test')
  const read = createNews(
    async (url) => {
      calls++
      if (!String(url).includes('cointelegraph') || time > now) throw new Error('upstream')
      return new Response(page(story + story))
    },
    () => time,
  )
  const api = createApi(undefined, undefined, undefined, read)
  t.after(() => api.close())
  const [first] = await Promise.all([read(), read()])
  assert.equal(first.items.length, 1)
  assert.deepEqual(first.unavailable, ['CoinDesk'])
  assert.equal(calls, 2)
  time += 300000
  assert.equal((await read()).unavailable.length, 2)
  time += 3600000
  const result = await api.inject('/v1/news')
  assert.equal(result.statusCode, 503)
  assert.deepEqual(result.json(), { error: 'news_unavailable' })
})
