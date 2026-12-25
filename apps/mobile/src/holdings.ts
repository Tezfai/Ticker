import { type Asset, assets, type Quote, stalePrice } from './crypto'
export type Holdings = Partial<Record<Asset, string>>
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
      ([id, units]) =>
        !Object.hasOwn(assets, id) || typeof units !== 'string' || !validUnits(units),
    )
  )
    throw new Error()
  return obj
}
// Use the provider's decimal representation and round each position to the nearest cent.
export function positionCents(units: string, price: number) {
  if (!validUnits(units) || !Number.isFinite(price) || price <= 0) throw new Error()
  const [text, exponent = '0'] = String(price).split('e')
  const digits = (s: string) => BigInt(s.replace('.', ''))
  const decimals = (s: string) => s.split('.')[1]?.length ?? 0
  const places = decimals(units) + decimals(text) - Number(exponent) - 2
  const product = digits(units) * digits(text)
  const divisor = BigInt(`1${'0'.repeat(Math.abs(places))}`)
  if (places <= 0) return product * divisor
  return (product + divisor / 2n) / divisor
}
export function totalCents(holdings: Holdings, prices: Map<Asset, Quote>, now: number) {
  let total = 0n
  for (const id of Object.keys(holdings) as Asset[]) {
    const quote = prices.get(id)
    if (!quote || stalePrice(quote, now)) return null
    total += positionCents(holdings[id] ?? '', quote.price)
  }
  return total
}
export function formatCents(value: bigint) {
  const dollars = String(value / 100n).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return `$${dollars}.${String(value % 100n).padStart(2, '0')}`
}
