import { catalog } from './market'

export type FilingRevision = {
  id: string
  form: string
  title: string
  filedAt: string
  reportDate: string | null
  amended: boolean
  itemLabels: string[]
  url: string
  indexUrl: string
}

export type Filing = {
  id: string
  symbol: string
  company: string
  cik?: number
  form: string
  title: string
  importance: number
  filedAt: string
  reportDate?: string | null
  amended?: boolean
  itemLabels?: string[]
  url: string
  indexUrl?: string
  revisions?: FilingRevision[]
}

export type EventReaction = {
  source: 'Alpha Vantage'
  beforeDate: string
  beforeClose: number
  afterDate: string
  afterClose: number
  changePct: number
}

export type Feed = {
  source: string
  checkedAt: string
  windowDays: number
  unavailable: string[]
  items: Filing[]
}

export type SecurityEvents = {
  source: string
  checkedAt: string
  symbol: string
  unavailable: boolean
  items: Filing[]
}

export type EventDetailData = {
  source: string
  checkedAt: string
  event: Filing
  related: Filing[]
  reaction: EventReaction | null
}

export type Ranked = Filing & { score: number; reasons: string[] }

const secUrl = (url: unknown): url is string =>
  typeof url === 'string' && url.startsWith('https://www.sec.gov/Archives/')

export function sanitizeFiling(raw: unknown): Filing | null {
  const f = raw as Filing
  if (
    !f ||
    typeof f.id !== 'string' ||
    !/^\d{10}-\d\d-\d{6}$/.test(f.id) ||
    typeof f.symbol !== 'string' ||
    !Object.hasOwn(catalog.USD, f.symbol) ||
    !Number.isFinite(f.importance) ||
    typeof f.company !== 'string' ||
    typeof f.form !== 'string' ||
    typeof f.title !== 'string' ||
    typeof f.filedAt !== 'string' ||
    !Number.isFinite(Date.parse(f.filedAt)) ||
    (f.reportDate != null && typeof f.reportDate !== 'string') ||
    (f.amended !== undefined && typeof f.amended !== 'boolean') ||
    !secUrl(f.url)
  )
    return null
  const revisions = Array.isArray(f.revisions)
    ? f.revisions.filter(
        (r) => r && typeof r.id === 'string' && secUrl(r.url) && secUrl(r.indexUrl),
      )
    : undefined
  return {
    ...f,
    indexUrl: secUrl(f.indexUrl) ? f.indexUrl : undefined,
    itemLabels: Array.isArray(f.itemLabels)
      ? f.itemLabels.filter((x): x is string => typeof x === 'string')
      : undefined,
    revisions,
  }
}

function sanitizeReaction(raw: unknown): EventReaction | null {
  const r = raw as EventReaction
  if (
    r?.source !== 'Alpha Vantage' ||
    typeof r.beforeDate !== 'string' ||
    typeof r.afterDate !== 'string' ||
    typeof r.beforeClose !== 'number' ||
    !Number.isFinite(r.beforeClose) ||
    r.beforeClose <= 0 ||
    typeof r.afterClose !== 'number' ||
    !Number.isFinite(r.afterClose) ||
    r.afterClose <= 0 ||
    typeof r.changePct !== 'number' ||
    !Number.isFinite(r.changePct)
  )
    return null
  return r
}

export function importanceLabel(level: number) {
  if (level >= 3) return 'High impact'
  if (level === 2) return 'Material'
  return 'Filing'
}

export async function loadFeed(origin: string | undefined, signal: AbortSignal): Promise<Feed> {
  if (!origin) throw new Error('Missing API address')
  const response = await fetch(`${origin}/v1/feed`, { signal, cache: 'no-store' })
  if (!response.ok) throw new Error(`Feed responded ${response.status}`)
  const data = await response.json()
  if (!Array.isArray(data?.items) || !Array.isArray(data.unavailable) || !data.checkedAt)
    throw new Error('Unexpected feed response')
  return {
    ...data,
    items: data.items.map(sanitizeFiling).filter((x: Filing | null): x is Filing => x !== null),
  }
}

export async function loadSecurityEvents(
  origin: string | undefined,
  symbol: string,
  signal: AbortSignal,
): Promise<SecurityEvents> {
  if (!origin) throw new Error('Missing API address')
  const response = await fetch(`${origin}/v1/securities/${encodeURIComponent(symbol)}/events`, {
    signal,
    cache: 'no-store',
  })
  if (!response.ok) throw new Error(`Events responded ${response.status}`)
  const data = await response.json()
  if (!Array.isArray(data?.items) || typeof data.checkedAt !== 'string')
    throw new Error('Unexpected events response')
  return {
    source: typeof data.source === 'string' ? data.source : 'SEC EDGAR',
    checkedAt: data.checkedAt,
    symbol: typeof data.symbol === 'string' ? data.symbol : symbol,
    unavailable: Boolean(data.unavailable),
    items: data.items.map(sanitizeFiling).filter((x: Filing | null): x is Filing => x !== null),
  }
}

export async function loadEvent(
  origin: string | undefined,
  id: string,
  signal: AbortSignal,
): Promise<EventDetailData> {
  if (!origin) throw new Error('Missing API address')
  const response = await fetch(`${origin}/v1/events/${encodeURIComponent(id)}`, {
    signal,
    cache: 'no-store',
  })
  if (!response.ok) throw new Error(`Event responded ${response.status}`)
  const data = await response.json()
  const event = sanitizeFiling(data?.event)
  if (!event || typeof data?.checkedAt !== 'string') throw new Error('Unexpected event response')
  const related = Array.isArray(data.related)
    ? data.related.map(sanitizeFiling).filter((x: Filing | null): x is Filing => x !== null)
    : []
  return {
    source: typeof data.source === 'string' ? data.source : 'SEC EDGAR',
    checkedAt: data.checkedAt,
    event,
    related,
    reaction: sanitizeReaction(data.reaction),
  }
}

// Ranks against the snapshot time so the order holds still while someone scrolls.
export function rankFeed(feed: Feed, followed: string[], muted: string[]): Ranked[] {
  const asOf = Date.parse(feed.checkedAt)
  return feed.items
    .filter((f) => !muted.includes(f.symbol))
    .map((f) => {
      const days = Math.max(0, Math.floor((asOf - Date.parse(f.filedAt)) / 86_400_000))
      const follow = followed.includes(f.symbol) ? 30 : 0
      const importance = f.importance * 10
      const freshness = Math.max(0, 40 - days)
      return {
        ...f,
        score: follow + importance + freshness,
        reasons: [`follow ${follow}`, `importance ${importance}`, `freshness ${freshness}`],
      }
    })
    .sort(
      (a, b) => b.score - a.score || b.filedAt.localeCompare(a.filedAt) || a.id.localeCompare(b.id),
    )
}
export function latestFeed(feed: Feed, muted: string[]) {
  return feed.items.filter((f) => !muted.includes(f.symbol))
}
