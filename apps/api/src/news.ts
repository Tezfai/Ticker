import { createHash } from 'node:crypto'
import { parser } from 'sax'

const feeds = {
  CoinDesk: 'https://www.coindesk.com/arc/outboundfeeds/rss/',
  Cointelegraph: 'https://cointelegraph.com/rss',
}
type Publisher = keyof typeof feeds | 'InvestingLive'
const origins = {
  CoinDesk: 'https://www.coindesk.com',
  Cointelegraph: 'https://cointelegraph.com',
  InvestingLive: 'https://investinglive.com',
}
type Story = { id: string; title: string; url: string; source: Publisher; publishedAt: string }
const publishers = Object.keys(feeds) as (keyof typeof feeds)[]
const limit = 1_000_000

export function parseNews(xml: string, source: keyof typeof feeds, now: number) {
  if (xml.length > limit || /<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error('Unsupported document')
  const document = parser(true, { strictEntities: true })
  const stories: Story[] = []
  const tags: string[] = []
  let item: Record<string, string> = {}
  document.onopentag = ({ name }) => {
    if (tags.length > 40) throw new Error('Deep nesting')
    tags.push(name)
    if (name === 'item') item = {}
  }
  document.ontext = document.oncdata = (value) => {
    const tag = tags.at(-1)
    if (tags.at(-2) === 'item' && tag && ['title', 'pubDate', 'link'].includes(tag))
      item[tag] = (item[tag] ?? '') + value
  }
  document.onclosetag = () => {
    if (tags.pop() !== 'item') return
    const title = item.title?.replace(/\s+/g, ' ').trim()
    const when = Date.parse(item.pubDate ?? '')
    if (
      !title ||
      title.length > 350 ||
      !Number.isFinite(when) ||
      when > now + 60000 ||
      !URL.canParse(item.link ?? '')
    )
      return
    const url = new URL(item.link)
    if (
      url.origin !== new URL(feeds[source]).origin ||
      url.username ||
      url.password ||
      url.pathname.length < 5 ||
      url.href.length > 2048
    )
      return
    url.hash = ''
    url.search = ''
    const id = createHash('sha256').update(url.href).digest('hex')
    stories.push({ id, source, title, url: url.href, publishedAt: new Date(when).toISOString() })
  }
  document.write(xml).close()
  if (!stories.length) throw new Error('No usable stories')
  return stories
}

async function load(source: keyof typeof feeds, fetcher: typeof fetch, clock: () => number) {
  const response = await fetcher(feeds[source], {
    redirect: 'error',
    signal: AbortSignal.timeout(9000),
    headers: { Accept: 'application/rss+xml, application/xml, text/xml' },
  })
  if (!response.ok || !response.body) throw new Error('Unavailable')
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let xml = '',
    bytes = 0
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    bytes += value.byteLength
    if (bytes > limit) {
      await reader.cancel()
      throw new Error('Oversized response')
    }
    xml += decoder.decode(value, { stream: true })
  }
  return parseNews(xml + decoder.decode(), source, clock())
}

export function parseFinnhub(raw: unknown, now: number): Story[] {
  if (!Array.isArray(raw) || raw.length > 1000) throw new Error()
  const items: Story[] = []
  for (const r of raw) {
    if (
      typeof r?.headline !== 'string' ||
      !r.headline.trim() ||
      r.headline.length > 350 ||
      typeof r.url !== 'string' ||
      r.url.length > 2048 ||
      !URL.canParse(r.url) ||
      !Number.isSafeInteger(r.datetime) ||
      r.datetime <= 0 ||
      r.datetime * 1000 > now + 60000
    )
      continue
    const url = new URL(r.url)
    const source = (Object.keys(origins) as Publisher[]).find((p) => origins[p] === url.origin)
    if (!source || url.username || url.password || url.pathname.length < 5) continue
    url.hash = ''
    url.search = ''
    items.push({
      source,
      id: createHash('sha256').update(url.href).digest('hex'),
      url: url.href,
      title: r.headline.trim(),
      publishedAt: new Date(r.datetime * 1000).toISOString(),
    })
  }
  if (!items.length) throw new Error()
  return items
}

export function createNews(fetcher = fetch, clock = Date.now, key?: string) {
  const cache = new Map<string, { stories: Story[]; checked: number }>()
  let next = 0
  let pending: Promise<void> | undefined
  const failures = new Set<string>()
  const sources: Array<keyof typeof feeds | 'Finnhub'> = key
    ? [...publishers, 'Finnhub']
    : publishers
  async function update() {
    next = clock() + 300000
    await Promise.all(
      sources.map(async (source) => {
        try {
          let stories: Story[]
          if (source === 'Finnhub') {
            const response = await fetcher('https://finnhub.io/api/v1/news?category=crypto', {
              headers: { 'X-Finnhub-Token': key ?? '' },
              redirect: 'error',
              signal: AbortSignal.timeout(9000),
            })
            if (!response.ok) throw new Error()
            stories = parseFinnhub(await response.json(), clock())
          } else stories = await load(source, fetcher, clock)
          cache.set(source, { stories, checked: clock() })
          failures.delete(source)
        } catch {
          failures.add(source)
        }
      }),
    )
  }
  return async () => {
    if (!pending && clock() >= next)
      pending = update().finally(() => {
        pending = undefined
      })
    await pending
    const recent = [...cache.values()].filter((x) => clock() - x.checked < 3600000)
    const unique = new Map<string, Story>()
    for (const story of recent.flatMap((x) => x.stories)) unique.set(story.id, story)
    const items = [...unique.values()]
      .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt))
      .slice(0, 120)
    if (!items.length) throw new Error('News unavailable')
    return {
      items,
      viaFinnhub: recent.some((x) => cache.get('Finnhub') === x),
      unavailable: [...failures],
      checkedAt: new Date(Math.max(...recent.map((x) => x.checked))).toISOString(),
    }
  }
}
export type NewsSource = ReturnType<typeof createNews>
