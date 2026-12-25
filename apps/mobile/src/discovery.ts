import { mentions } from './briefing'
import { type Asset, assets, ids, oldestQuoteAt, type Quote, stalePrice } from './crypto'
import { catalog, type Market } from './market'
import type { Story } from './news'

type Listing = { symbol: string; name: string } & (
  | { section: 'Crypto'; id: Asset }
  | { section: Market }
)

const directory: Listing[] = [
  ...ids.map((id) => ({ section: 'Crypto' as const, id, ...assets[id] })),
  ...(['USD', 'CAD', 'FX'] as const).flatMap((section) =>
    Object.entries(catalog[section]).map(([symbol, name]) => ({ section, symbol, name })),
  ),
]

const compact = (value: string) => value.toLowerCase().replace(/[\s/$._-]+/g, '')
export const displaySymbol = (symbol: string) => symbol.replace(/\.TRT$/, '')

function relevance(entry: Listing, term: string) {
  const ticker = compact(displaySymbol(entry.symbol))
  const name = compact(entry.name)
  if (term === ticker || term === compact(entry.symbol)) return 5
  if (term === name || (entry.section === 'Crypto' && term === compact(entry.id))) return 4
  if (ticker.startsWith(term) || name.startsWith(term)) return 3
  if (ticker.includes(term) || name.includes(term)) return 2
  if (term === compact(entry.section)) return 1
  return 0
}

export function searchTicker(query: string, pins: Asset[], followed: string[], stories: Story[]) {
  const term = compact(query)
  if (!term) return { instruments: [], headlines: [] }
  const instruments = directory
    .map((entry) => ({
      ...entry,
      score: relevance(entry, term),
      pinned:
        entry.section === 'Crypto' ? pins.includes(entry.id) : followed.includes(entry.symbol),
    }))
    .filter((item) => item.score > 0)
    .sort(
      (a, b) =>
        b.score - a.score ||
        Number(b.pinned) - Number(a.pinned) ||
        a.symbol.localeCompare(b.symbol),
    )

  // Resolve exact coin searches with the same aliases and cashtags as Following.
  const exact = instruments[0]
  const coin = exact?.section === 'Crypto' && exact.score >= 4 ? exact.id : undefined
  const words = (text: string) =>
    text
      .toLowerCase()
      .replace(/[\s$.,!?:;/"’'()–—-]+/g, ' ')
      .trim()
  const phrase = words(query)
  const exactTicker = coin && exact.score === 5
  const seen = new Set<string>()
  const headlines = [...stories]
    .sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt))
    .filter((story) => {
      if (seen.has(story.id) || seen.has(story.url)) return false
      const byCoin = coin && mentions(story.title).includes(coin)
      const byText = !exactTicker && phrase && ` ${words(story.title)}`.includes(` ${phrase}`)
      if (!byCoin && !byText) return false
      seen.add(story.id)
      seen.add(story.url)
      return true
    })
  return { instruments, headlines }
}

type Mover = Quote & { change24h: number }

export function coinMovers(prices: Map<Asset, Quote>, now: number) {
  const fresh = ids
    .map((id) => prices.get(id))
    .filter((q): q is Mover => !!q && !stalePrice(q, now) && q.change24h !== null)
  const gainers = fresh.filter((q) => q.change24h > 0).sort((a, b) => b.change24h - a.change24h)
  const losers = fresh.filter((q) => q.change24h < 0).sort((a, b) => a.change24h - b.change24h)
  return {
    gainers,
    losers,
    eligible: fresh.length,
    flat: fresh.length - gainers.length - losers.length,
    oldest: oldestQuoteAt(
      fresh.map((q) => q.id),
      prices,
    ),
  }
}
