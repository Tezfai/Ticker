import { type Asset, assets, ids } from './crypto'
import { type Filing, sanitizeFiling } from './feed'
import { catalog } from './market'
import { parseNews, type Story } from './news'

export type Entry = Story | Filing
export type Channel = 'Latest' | 'Following' | 'Filings' | 'Saved'
export const savedLimit = 30
export const isStory = (item: Entry): item is Story => 'publishedAt' in item
export const entryTime = (item: Entry) => (isStory(item) ? item.publishedAt : item.filedAt)

export function needsFilings(channel: Channel, followed: string[]) {
  return (
    channel === 'Filings' ||
    (channel === 'Following' && followed.some((symbol) => Object.hasOwn(catalog.USD, symbol)))
  )
}

// Require a cashtag for ambiguous English words. Match multiword names before
// their prefixes so an Ethereum Classic headline doesn't count as ether.
const ambiguous = new Set([
  'LINK',
  'DOT',
  'OP',
  'NEAR',
  'APT',
  'ETC',
  'RENDER',
  'GRAM',
  'ATOM',
  'HYPE',
  'UNI',
  'ICP',
  'POL',
  'WIF',
  'FET',
  'VET',
  'TON',
  'BONK',
])
const names = new Map(
  ids.flatMap((id) => {
    const { name, symbol } = assets[id]
    return name.toUpperCase() === symbol.toUpperCase() ||
      [
        'optimism',
        'stellar',
        'cosmos',
        'avalanche-2',
        'jupiter-exchange-solana',
        'injective-protocol',
      ].includes(id)
      ? []
      : [[name.toLowerCase(), id] as const]
  }),
)
names.set('ether', 'ethereum')
names.set('ripple', 'ripple')
const symbols = new Map(ids.map((id) => [assets[id].symbol.toUpperCase(), id]))

export function mentions(title: string) {
  const tokens = title.match(/\$?[a-zA-Z0-9]+/g) ?? []
  const matches = new Set<Asset>()
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]
    for (let length = Math.min(3, tokens.length - i); length >= 1; length--) {
      const name = names.get(
        tokens
          .slice(i, i + length)
          .join(' ')
          .toLowerCase(),
      )
      if (!name) continue
      matches.add(name)
      i += length - 1
      break
    }
    const cashtag = token.startsWith('$')
    const key = cashtag ? token.slice(1).toUpperCase() : token
    const id = symbols.get(key)
    if (id && (cashtag || !ambiguous.has(key))) matches.add(id)
  }
  return [...matches]
}

export function briefing(
  channel: Channel,
  stories: Story[],
  filings: Filing[],
  pins: Asset[],
  followed: string[],
  muted: string[],
  saved: Entry[],
): Entry[] {
  if (channel === 'Saved') return saved
  const allowed = filings.filter((item) => !muted.includes(item.symbol))
  const items: Entry[] =
    channel === 'Latest'
      ? [...stories]
      : channel === 'Filings'
        ? allowed
        : [
            ...stories.filter((story) => mentions(story.title).some((id) => pins.includes(id))),
            ...allowed.filter((item) => followed.includes(item.symbol)),
          ]
  return items.sort(
    (a, b) => Date.parse(entryTime(b)) - Date.parse(entryTime(a)) || a.id.localeCompare(b.id),
  )
}

// Save a reference to the original, never article text, market data or threads.
function reference(item: Entry): Entry {
  if (isStory(item)) {
    const { id, url, source, title, publishedAt } = item
    return { id, url, source, title, publishedAt }
  }
  const {
    id,
    url,
    indexUrl,
    symbol,
    title,
    company,
    form,
    importance,
    filedAt,
    amended,
    reportDate,
  } = item
  return {
    id,
    url,
    symbol,
    title,
    company,
    form,
    importance,
    filedAt,
    ...(indexUrl ? { indexUrl } : {}),
    ...(amended !== undefined ? { amended } : {}),
    ...(reportDate !== undefined ? { reportDate } : {}),
  }
}
export function toggleSaved(items: Entry[], item: Entry) {
  if (items.some((row) => row.id === item.id)) return items.filter((row) => row.id !== item.id)
  if (items.length >= savedLimit) throw new Error('Reading list full')
  return [reference(item), ...items]
}

export function decodeSaved(value: string | null, now: number): Entry[] {
  if (value === null) return []
  const items = JSON.parse(value)
  if (!Array.isArray(items) || items.length > savedLimit) throw new Error('Invalid reading list')
  return items.map((item: Entry) => {
    if (!item || typeof item !== 'object') throw new Error('Invalid entry')
    if (isStory(item)) {
      const news = parseNews({ items: [item], checkedAt: item.publishedAt, unavailable: [] }, now)
      return reference(news.items[0])
    }
    const filing = sanitizeFiling(item)
    if (!filing) throw new Error('Invalid filing')
    return reference(filing)
  })
}
