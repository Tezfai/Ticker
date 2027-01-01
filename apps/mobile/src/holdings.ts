import { type Asset, assets, ids, type Quote, stalePrice } from './crypto'
import { catalog, type MarketPrice, marketStale } from './market'

/** Coin ids are lower case and stock symbols upper case, so one list can hold both. */
export type Holdings = Record<string, string>
export type Money = 'USD' | 'CAD'
export type Kind = 'coin' | 'USD' | 'CAD'

export const kindNames: Record<Kind, string> = {
  coin: 'Coins',
  USD: 'US stocks',
  CAD: 'Canadian stocks',
}
export function kindOf(id: string): Kind | null {
  if (Object.hasOwn(assets, id)) return 'coin'
  if (Object.hasOwn(catalog.USD, id)) return 'USD'
  return Object.hasOwn(catalog.CAD, id) ? 'CAD' : null
}
export const currencyOf = (id: string): Money => (kindOf(id) === 'CAD' ? 'CAD' : 'USD')
export function labelOf(id: string) {
  const kind = kindOf(id)
  if (kind === 'coin') return assets[id as Asset]
  const names: Record<string, string> = kind === 'CAD' ? catalog.CAD : catalog.USD
  return { symbol: id.replace('.TRT', ''), name: names[id] ?? id }
}

const choices = [...ids, ...Object.keys(catalog.USD), ...Object.keys(catalog.CAD)]
/** Coins and stocks by symbol or name, with exact symbols first. */
export function holdingSearch(query: string) {
  const term = query.trim().toLowerCase()
  const rank = (id: string) => {
    const { symbol, name } = labelOf(id)
    if (symbol.toLowerCase() === term || name.toLowerCase() === term) return 0
    return symbol.toLowerCase().startsWith(term) || name.toLowerCase().startsWith(term) ? 1 : 2
  }
  return choices
    .filter((id) => Object.values(labelOf(id)).some((text) => text.toLowerCase().includes(term)))
    .sort((a, b) => rank(a) - rank(b))
}

export function validUnits(s: string) {
  return /^(?:0|[1-9]\d{0,14})(?:\.\d{1,12})?$/.test(s) && /[1-9]/.test(s)
}
export function decodeHoldings(value: string | null): Holdings {
  if (value === null) return {}
  const obj = JSON.parse(value)
  if (
    !obj ||
    typeof obj !== 'object' ||
    Array.isArray(obj) ||
    Object.entries(obj).some(
      ([id, units]) => !kindOf(id) || typeof units !== 'string' || !validUnits(units),
    )
  )
    throw new Error()
  return obj
}

/** What the reader paid in total for a holding, in the currency they paid with. */
export type Paid = Record<string, { amount: string; currency: Money }>
export const validAmount = (s: string) => validUnits(s) && /^\d+(?:\.\d{1,2})?$/.test(s)

/** Quantities and what was paid are saved as one text, so a save never leaves only half of a change. */
export const encodeBook = (units: Holdings, paid: Paid) => JSON.stringify({ units, paid })
export function decodeBook(value: string): { holdings: Holdings; paid: Paid } {
  const { units, paid } = JSON.parse(value) ?? {}
  const holdings = decodeHoldings(JSON.stringify(units ?? null))
  if (
    !paid ||
    typeof paid !== 'object' ||
    Array.isArray(paid) ||
    Object.entries<Partial<Paid[string]> | null>(paid).some(
      ([id, x]) =>
        !Object.hasOwn(holdings, id) ||
        typeof x?.amount !== 'string' ||
        !validAmount(x.amount) ||
        (x.currency !== 'USD' && x.currency !== 'CAD'),
    )
  )
    throw new Error()
  return { holdings, paid }
}

/** A decimal as a whole number and its count of decimal places, without binary rounding. */
function exact(value: string | number) {
  const [text, exponent = '0'] = String(value).split('e')
  const places = (text.split('.')[1]?.length ?? 0) - Number(exponent)
  return { digits: BigInt(text.replace('.', '')), places }
}
/**
 * Units times price in cents, rounded once to the nearest. `rate` is Canadian dollars for one
 * US dollar, and `to` the currency wanted when the price is in the other one.
 */
export function positionCents(units: string, price: number, to?: Money, rate = 1) {
  if (!validUnits(units) || ![price, rate].every((n) => Number.isFinite(n) && n > 0))
    throw new Error()
  const [a, b, r] = [exact(units), exact(price), exact(to ? rate : 1)]
  let top = a.digits * b.digits
  let below = 1n
  // Cents are two places, so two fewer remain to be divided away.
  let places = a.places + b.places - 2
  if (to === 'USD') {
    below = r.digits
    places -= r.places
  } else {
    top *= r.digits
    places += r.places
  }
  if (places > 0) below *= 10n ** BigInt(places)
  else top *= 10n ** BigInt(-places)
  return (top + below / 2n) / below
}

export type Price = { price: number; currency: Money; change: number | null; at: string }
/** Fresh prices only. A coin is stale after 15 minutes and a market price after seven days. */
export function freshPrices(
  held: string[],
  coins: Map<Asset, Quote>,
  markets: Partial<Record<Kind, Map<string, MarketPrice>>>,
  now: number,
) {
  const fresh = new Map<string, Price>()
  for (const id of held) {
    const kind = kindOf(id)
    if (kind === 'coin') {
      const q = coins.get(id as Asset)
      if (q && !stalePrice(q, now))
        fresh.set(id, { price: q.price, currency: 'USD', change: q.change24h, at: q.updatedAt })
    } else if (kind) {
      const q = markets[kind]?.get(id)
      if (q && !marketStale(q.at, now))
        fresh.set(id, { price: q.price, currency: kind, change: q.change, at: q.at })
    }
  }
  return fresh
}

export type Line = {
  id: string
  cents: bigint
  /** Tenths of a percent. All lines add up to exactly 1,000. */
  tenths: number
  currency: Money
  change: number | null
  at: string
}
export type Valued = {
  /** Largest first. Empty while a price or the exchange rate is missing. */
  lines: Line[]
  total: bigint | null
  /** Holdings without a fresh price. */
  missing: string[]
  needsRate: boolean
}

export function valueHoldings(
  holdings: Holdings,
  prices: Map<string, Price>,
  show: Money,
  rate: number | null,
): Valued {
  const held = Object.keys(holdings)
  const missing = held.filter((id) => !prices.has(id))
  const needsRate = rate === null && held.some((id) => currencyOf(id) !== show)
  if (missing.length || needsRate) return { lines: [], total: null, missing, needsRate }
  const rows = held.flatMap((id) => {
    const q = prices.get(id)
    if (!q) return []
    const cents =
      q.currency === show
        ? positionCents(holdings[id], q.price)
        : positionCents(holdings[id], q.price, show, rate ?? 0)
    return [{ id, cents, currency: q.currency, change: q.change, at: q.at }]
  })
  const total = rows.reduce((sum, row) => sum + row.cents, 0n)
  return { lines: allocation(rows), total, missing, needsRate }
}

// Largest remainders distribute the last tenths so rounded slices total exactly 100%.
// Keep the original integer precision even for balances beyond Number.MAX_SAFE_INTEGER.
export function allocation<T extends { cents: bigint }>(items: T[]) {
  const total = items.reduce((sum, row) => sum + row.cents, 0n)
  if (total === 0n) return []
  const rows = items.map((item) => {
    const scaled = item.cents * 1000n
    return { item, tenths: Number(scaled / total), remainder: scaled % total }
  })
  const left = 1000 - rows.reduce((sum, row) => sum + row.tenths, 0)
  rows.sort((a, b) => (a.remainder === b.remainder ? 0 : a.remainder > b.remainder ? -1 : 1))
  for (const row of rows.slice(0, left)) row.tenths++
  return rows
    .map(({ item, tenths }) => ({ ...item, tenths }))
    .sort((a, b) => (a.cents === b.cents ? 0 : a.cents > b.cents ? -1 : 1))
}

/** The latest daily move of each price, added up. Exchange rate moves are not part of it. */
export function dayMove(lines: Line[]) {
  let move = 0
  let before = 0
  const left: string[] = []
  for (const { id, cents, change } of lines) {
    if (change === null || change <= -100) {
      left.push(id)
      continue
    }
    const start = Number(cents) / (1 + change / 100)
    before += start
    move += Number(cents) - start
  }
  return before > 0 ? { cents: Math.round(move), pct: (move / before) * 100, left } : null
}

export type Gain = { cents: bigint; pct: number }
/**
 * Today's value minus what was paid, in the currency on screen. Both sides use today's exchange
 * rate, so the percentage is the same in either currency, apart from rounding to cents.
 */
export function gainsOf(lines: Line[], paid: Paid, show: Money, rate: number | null) {
  const each = new Map<string, Gain>()
  const left: string[] = []
  let needsRate = false
  let gain = 0n
  let cost = 0n
  for (const { id, cents } of lines) {
    const x = Object.hasOwn(paid, id) ? paid[id] : undefined
    const foreign = x !== undefined && x.currency !== show
    if (foreign && rate === null) needsRate = true
    if (!x || (foreign && rate === null)) {
      left.push(id)
      continue
    }
    const spent = foreign ? positionCents(x.amount, 1, show, rate ?? 0) : positionCents(x.amount, 1)
    // A cent paid in Canadian dollars can round to nothing in US dollars.
    if (spent === 0n) {
      left.push(id)
      continue
    }
    each.set(id, { cents: cents - spent, pct: percentOf(cents - spent, spent) })
    gain += cents - spent
    cost += spent
  }
  return { each, left, needsRate, total: cost ? { cents: gain, pct: percentOf(gain, cost) } : null }
}
const percentOf = (part: bigint, whole: bigint) => (Number(part) / Number(whole)) * 100

export function formatCents(value: bigint) {
  const dollars = String(value / 100n).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return `$${dollars}.${String(value % 100n).padStart(2, '0')}`
}
export function signedCents(value: number) {
  const text = formatCents(BigInt(Math.abs(Math.round(value))))
  return Math.round(value) === 0 ? text : `${value > 0 ? '+' : '-'}${text}`
}
export const shareText = (tenths: number, cents = 1n) =>
  tenths === 0 && cents > 0n ? '<0.1%' : `${(tenths / 10).toFixed(1)}%`
