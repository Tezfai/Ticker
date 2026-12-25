import { z } from 'zod'
import { issuers } from './filings.js'

const tickers = [...issuers.map(({ symbol }) => symbol.replace('.', '-')), 'SPY']
const endpoint = `https://api.tiingo.com/tiingo/equity/intraday/${tickers.join(',')}`
const maxAge = 15 * 60_000
const interval = 120_000
const row = z.object({
  ticker: z.string(),
  timestamp: z.iso.datetime({ offset: true }),
  tngoLast: z.number().positive(),
  prevClose: z.number().positive(),
  prevDate: z.iso.date(),
})
type Reference = z.infer<typeof row>
const eastern = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'America/New_York',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  hourCycle: 'h23',
})
// Compare the two decimal inputs before rounding. The neutral endpoints are inclusive.
export function classify(value: number, close: number) {
  const scaled = value * 1000
  const tolerance = 4 * Number.EPSILON * Math.max(scaled, close * 1000)
  if (scaled > close * 1008 + tolerance) return 'up'
  if (scaled < close * 992 - tolerance) return 'down'
  return 'neutral'
}

export function summarize(input: unknown, now: number) {
  if (!Array.isArray(input) || input.length > tickers.length)
    throw new Error('Unexpected quote batch')
  const rows = new Map<string, Reference>()
  for (const raw of input) {
    const item = row.safeParse(raw)
    if (!item.success || !tickers.includes(item.data.ticker)) continue
    if (rows.has(item.data.ticker)) throw new Error('Ambiguous quote batch')
    rows.set(item.data.ticker, item.data)
  }
  let up = 0,
    down = 0,
    flat = 0,
    stale = 0
  let proxy: 'up' | 'neutral' | 'down' | 'unavailable' | 'stale' = 'unavailable'
  let expiry = now + maxAge
  for (const [ticker, item] of rows) {
    const at = Date.parse(item.timestamp)
    const age = now - at
    const spy = ticker === 'SPY'
    if (age < -60_000) continue
    if (age >= maxAge) {
      if (spy) proxy = 'stale'
      else stale++
      continue
    }
    // Tiingo rolls the adjusted close at 20:00 ET. A null prevDate (excluded
    // in the schema) is a temporary trade, not an official adjusted close.
    const parts = eastern.formatToParts(at)
    const part = (key: string) => Number(parts.find((p) => p.type === key)?.value)
    const diff =
      (Date.UTC(part('year'), part('month') - 1, part('day')) - Date.parse(item.prevDate)) /
      86_400_000
    if (diff < 0 || diff > 5 || (diff === 0 && part('hour') < 20)) continue
    expiry = Math.min(expiry, at + maxAge)
    if (spy) proxy = classify(item.tngoLast, item.prevClose)
    else if (item.tngoLast > item.prevClose) up++
    else if (item.tngoLast < item.prevClose) down++
    else flat++
  }
  const total = issuers.length
  // Only aggregate counts and a broad state leave this request. Never cache
  // the inputs or return individual prices, changes, or per-symbol directions.
  return {
    source: 'Tiingo' as const,
    checkedAt: new Date(now).toISOString(),
    expiresAt: new Date(expiry).toISOString(),
    proxy,
    up,
    down,
    flat,
    stale,
    total,
  }
}

export class MarketCooldown extends Error {
  constructor(readonly seconds: number) {
    super('Refresh paused')
  }
}

export function createMarket(key: string, fetcher = fetch, clock = Date.now) {
  let next = 0
  return async () => {
    const now = clock()
    if (now < next) throw new MarketCooldown(Math.ceil((next - now) / 1000))
    next = now + interval
    const response = await fetcher(endpoint, {
      headers: { Authorization: `Token ${key}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(10_000),
      redirect: 'error',
      cache: 'no-store',
    })
    if (response.status === 429) {
      const seconds = Number(response.headers.get('retry-after'))
      const pause = Number.isSafeInteger(seconds) && seconds > 0 ? Math.max(120, seconds) : 3600
      next = clock() + pause * 1000
      throw new MarketCooldown(pause)
    }
    if (!response.ok) throw new Error('Market source unavailable')
    return summarize(await response.json(), clock())
  }
}

export type PrivateMarket = { device: string; read: ReturnType<typeof createMarket> }
