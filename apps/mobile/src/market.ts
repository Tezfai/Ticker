import markets from '@ticker/catalog/markets.json'
import { companies, maxSymbols, toggle } from './model'

export const catalog = { USD: Object.fromEntries(companies), CAD: markets.Canada, FX: markets.FX }
export const sources = { USD: 'Finnhub', CAD: 'Alpha Vantage', FX: 'Bank of Canada' }
export type Market = keyof typeof catalog
export const marketNames = { USD: 'US stocks', CAD: 'Canadian stocks', FX: 'Exchange rates' }
export type MarketPrice = {
  symbol: string
  price: number
  at: string
  change: number | null
  trend?: number[]
}
const positive = (n: number) => Number.isFinite(n) && n > 0
export const marketStale = (at: string, now: number) => now - Date.parse(at) >= 7 * 86400000

export function dailyChange(items: { date: string; close: number }[], now: number) {
  const last = items.at(-1)
  const previous = items.at(-2)
  if (!last || !previous || marketStale(last.date, now)) return null
  return ((last.close - previous.close) / previous.close) * 100
}

export function parseList(input: unknown, now: number) {
  const body = input as { market: Market; source: string; rows: MarketPrice[] }
  if (
    typeof body?.market !== 'string' ||
    !Object.hasOwn(catalog, body.market) ||
    body.source !== sources[body.market] ||
    !Array.isArray(body.rows) ||
    body.rows.length > Object.keys(catalog[body.market]).length
  )
    throw new Error('Invalid market')
  const prices = new Map<string, MarketPrice>()
  for (const row of body.rows) {
    if (
      !row ||
      typeof row.symbol !== 'string' ||
      !Object.hasOwn(catalog[body.market], row.symbol) ||
      !positive(row.price) ||
      (row.change !== null && (!Number.isFinite(row.change) || row.change < -100)) ||
      typeof row.at !== 'string' ||
      !(Date.parse(row.at) <= now + 60000)
    )
      continue
    if (prices.has(row.symbol)) throw new Error('Duplicate symbol')
    const { symbol, price, at, change, trend } = row
    const item: MarketPrice = { symbol, price, at, change }
    if (body.market === 'USD' ? !at.endsWith('Z') : !/^\d{4}-\d\d-\d\d$/.test(at)) continue
    if (
      Array.isArray(trend) &&
      trend.length >= 2 &&
      trend.length <= 100 &&
      trend.every(positive) &&
      trend.at(-1) === price
    )
      item.trend = trend
    prices.set(symbol, item)
  }
  if (!prices.size) throw new Error('No available prices')
  return { market: body.market, prices }
}

export function marketRows(market: Market, query: string, pins: string[], onlyPins = false) {
  const normalize = (value: string) => value.toLowerCase().replaceAll(/[\s/]/g, '')
  const term = normalize(query)
  const items = Object.entries(catalog[market]).filter(
    ([symbol, name]) => normalize(symbol).includes(term) || normalize(name).includes(term),
  )
  const first = Array.from(new Set(pins)).flatMap((symbol) =>
    items.filter(([key]) => key === symbol),
  )
  return onlyPins ? first : [...first, ...items.filter(([key]) => !pins.includes(key))]
}

export function nextMarketPins(market: Market, symbol: string, pins: string[]) {
  if (!Object.hasOwn(catalog[market], symbol)) return null
  if (!pins.includes(symbol) && pins.length >= maxSymbols) return null
  return toggle(pins, symbol)
}

export type MarketOrder = 'default' | 'gainers' | 'losers' | 'symbol'

// Preserve the incoming order for ties, including pins in selection order.
export function orderInstruments<T>(
  items: T[],
  order: MarketOrder,
  symbol: (item: T) => string,
  freshChange: (item: T) => number | null | undefined,
) {
  if (order === 'default') return items
  if (order === 'symbol') {
    return [...items].sort((a, b) => symbol(a).localeCompare(symbol(b), 'en'))
  }
  const changes = items.map((item) => ({ item, value: freshChange(item) }))
  return changes
    .sort(({ value: a }, { value: b }) => {
      if (a == null) return b == null ? 0 : 1
      if (b == null) return -1
      return order === 'gainers' ? b - a : a - b
    })
    .map(({ item }) => item)
}

export const marketLabels = {
  up: 'Up',
  down: 'Down',
  neutral: 'Neutral',
  stale: 'Stale',
  unavailable: 'Unavailable',
}
export type Summary = {
  source: 'Tiingo'
  proxy: keyof typeof marketLabels
  up: number
  down: number
  flat: number
  total: number
  stale: number
  checkedAt: string
  expiresAt: string
}

export function parseSummary(input: unknown, now: number): Summary {
  const data = input as Summary
  const checked = Date.parse(data?.checkedAt)
  const expires = Date.parse(data?.expiresAt)
  if (
    data?.source !== 'Tiingo' ||
    typeof data.proxy !== 'string' ||
    !Object.hasOwn(marketLabels, data.proxy) ||
    data.total !== companies.length ||
    ![data.up, data.flat, data.down, data.stale].every((v) => Number.isInteger(v) && v >= 0) ||
    data.up + data.down + data.flat + data.stale > data.total ||
    typeof data.checkedAt !== 'string' ||
    typeof data.expiresAt !== 'string' ||
    !(checked <= now + 60_000 && expires > checked && expires > now && expires - checked <= 900_000)
  )
    throw new Error('Invalid market summary')
  return data
}
