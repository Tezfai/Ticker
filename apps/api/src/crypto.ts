import catalog from '@ticker/catalog/coins.json' with { type: 'json' }
import { z } from 'zod'

const coins = Object.keys(catalog)
const url = `https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&ids=${coins.join(',')}&sparkline=true&per_page=${coins.length}`
const interval = 5 * 60_000
const quote = z.object({
  id: z.enum(coins),
  current_price: z.number().positive(),
  price_change_percentage_24h: z.number().gte(-100).nullable(),
  last_updated: z.iso.datetime({ offset: true }),
  sparkline_in_7d: z
    .object({ price: z.array(z.number().positive()).min(2).max(180) })
    .nullish()
    .catch(null),
})

function normalize(input: unknown, now: number) {
  if (!Array.isArray(input) || input.length > coins.length) throw new Error('Unexpected batch')
  const rows = input.flatMap((item) => {
    const parsed = quote.safeParse(item)
    if (!parsed.success || Date.parse(parsed.data.last_updated) > now + 60_000) return []
    const { id, current_price, price_change_percentage_24h, last_updated, sparkline_in_7d } =
      parsed.data
    return [
      {
        id,
        price: current_price,
        change24h: price_change_percentage_24h,
        updatedAt: last_updated,
        week: sparkline_in_7d?.price ?? [],
      },
    ]
  })
  if (!rows.length || new Set(rows.map((r) => r.id)).size !== rows.length)
    throw new Error('Invalid batch')
  return { source: 'CoinGecko', currency: 'USD', rows }
}

export class CryptoPaused extends Error {
  constructor(readonly seconds: number) {
    super('Crypto refresh paused')
  }
}

export function createCrypto(key: string, fetcher = fetch, clock = Date.now) {
  let cached: ReturnType<typeof normalize> | undefined
  let next = 0
  let pending: Promise<ReturnType<typeof normalize>> | undefined
  async function refresh() {
    next = clock() + interval
    const response = await fetcher(url, {
      headers: { 'x-cg-demo-api-key': key },
      signal: AbortSignal.timeout(10000),
      redirect: 'error',
      cache: 'no-store',
    })
    if (response.status === 429) {
      const seconds = Number(response.headers.get('retry-after'))
      const delay = Number.isSafeInteger(seconds) && seconds > 0 ? Math.max(300, seconds) : 300
      next = clock() + delay * 1000
      throw new CryptoPaused(delay)
    }
    if (!response.ok) throw new Error('Crypto unavailable')
    cached = normalize(await response.json(), clock())
    return cached
  }
  return async () => {
    if (pending) return pending
    if (clock() < next) {
      if (cached) return cached
      throw new CryptoPaused(Math.ceil((next - clock()) / 1000))
    }
    cached = undefined
    pending = refresh().finally(() => {
      pending = undefined
    })
    return pending
  }
}
export type CryptoSource = ReturnType<typeof createCrypto>
