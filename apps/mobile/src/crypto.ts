import assets from '@ticker/catalog/coins.json'
import { crispPath } from './chart'
import { changeColor, day, night } from './colors'

export { assets }
export type Asset = keyof typeof assets
export const ids = Object.keys(assets) as Asset[]
export const starterPins: Asset[] = ['bitcoin', 'ethereum', 'solana']
export function coinSearch(query: string) {
  const term = query.trim().toLowerCase()
  return ids.filter((id) =>
    [assets[id].symbol, assets[id].name].some((value) => value.toLowerCase().includes(term)),
  )
}
export const stalePrice = (quote: Quote, now: number) => now - Date.parse(quote.updatedAt) >= 900000
export function oldestQuoteAt(selected: Asset[], prices: Map<Asset, Quote>) {
  let oldest: string | null = null
  for (const id of selected) {
    const at = prices.get(id)?.updatedAt
    if (at && (!oldest || Date.parse(at) < Date.parse(oldest))) oldest = at
  }
  return oldest
}
export const when = (value: string) =>
  new Date(value).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })
export function priceText(price: number) {
  if (price >= 1) return usd.format(price)
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumSignificantDigits: 5,
  }).format(price)
}
const changeFormat = new Intl.NumberFormat('en-US', {
  maximumFractionDigits: 2,
  minimumFractionDigits: 2,
  signDisplay: 'exceptZero',
})
export function changeText(change: number | null) {
  if (change === null) return 'Unavailable'
  if (change !== 0 && Math.abs(change) < 0.005) return change > 0 ? '+<0.01%' : '−<0.01%'
  return `${changeFormat.format(change)}%`
}
export type Quote = {
  id: Asset
  price: number
  change24h: number | null
  week: number[]
  updatedAt: string
}

export function parsePrices(input: unknown, now: number) {
  const result = input as { source: string; currency: string; rows: Quote[] }
  if (
    result?.source !== 'CoinGecko' ||
    result.currency !== 'USD' ||
    !Array.isArray(result.rows) ||
    result.rows.length > ids.length
  )
    throw new Error()
  const rows = result.rows.filter(
    (r) =>
      r &&
      typeof r.id === 'string' &&
      Object.hasOwn(assets, r.id) &&
      Number.isFinite(r.price) &&
      r.price > 0 &&
      (r.change24h === null || (Number.isFinite(r.change24h) && r.change24h >= -100)) &&
      typeof r.updatedAt === 'string' &&
      Date.parse(r.updatedAt) <= now + 60000 &&
      Array.isArray(r.week) &&
      r.week.length <= 180 &&
      r.week.every((v) => Number.isFinite(v) && v > 0),
  )
  if (!rows.length || new Set(rows.map((r) => r.id)).size !== rows.length) throw new Error()
  return rows
}

export function priceColor(change: number | null, gray: string, light: boolean) {
  if (change === null || Math.abs(change) <= 0.8) return gray
  const color = changeColor(change, light ? day : night)
  const strength = Math.min(1, Math.sqrt((Math.abs(change) - 0.8) / 3.2))
  const channel = (s: string, i: number) => Number.parseInt(s.slice(i, i + 2), 16)
  return (
    '#' +
    [1, 3, 5]
      .map((i) =>
        Math.round(channel(gray, i) * (1 - strength) + channel(color, i) * strength)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  )
}

export function weekLine(values: number[]) {
  if (values.length < 2) return null
  const low = Math.min(...values)
  const high = Math.max(...values)
  const y = (v: number) => (high === low ? 60 : 6 + 108 * ((high - v) / (high - low)))
  const points = values.map((v, i) => ({
    x: (i * 320) / (values.length - 1),
    y: y(v),
  }))
  const path = crispPath(points)
  return { path, low, high, lastY: points[points.length - 1].y }
}
