import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { bucket, priced, type Quote, type Rate, toHourly } from './history.js'
import type { Kraken } from './kraken.js'
import { hour, plan, universe } from './plan.js'
import {
  dataFiles,
  fingerprint,
  loadFunding,
  save,
  saveFunding,
  saveHours,
  saveQuotes,
} from './store.js'

export type Coverage = {
  symbol: string
  records: number
  /** Buckets the exchange repeated or left empty, and quotes that were crossed or one-sided. */
  repeated: number
  empty: number
  invalid: number
  firstAt: number | null
  lastAt: number | null
  hours: number
  missingCloses: number
  missingFills: number
  fundingHours: number
  fundingGaps: number
  source: string
}
export type Manifest = {
  from: number
  to: number
  savedAt: string
  contracts: Coverage[]
}

async function pool<T, R>(items: T[], size: number, run: (item: T, i: number) => Promise<R>) {
  const results: R[] = []
  let next = 0
  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, async () => {
      while (next < items.length) {
        const i = next++
        results[i] = await run(items[i], i)
      }
    }),
  )
  return results
}

/** Kraken's own CSV export: timestamp, contract, dollars per coin per hour, fraction per hour. */
export function parseArchive(text: string, symbol: string): Rate[] {
  const [header, ...lines] = text.trim().split(/\r?\n/)
  if (header !== 'timestamp,tradeable,absolute_rate,relative_rate')
    throw new Error('Unexpected funding archive columns')
  let last = 0
  return lines.map((line) => {
    const [time, contract, absolute, relative] = line.split(',')
    const rate = {
      at: Date.parse(`${time.replace(' ', 'T')}Z`) / 1000,
      // A blank must not turn into a rate of zero.
      absolute: absolute ? Number(absolute) : Number.NaN,
      relative: relative ? Number(relative) : Number.NaN,
    }
    if (
      contract !== symbol ||
      !(rate.at > last) ||
      rate.at % hour ||
      !Number.isFinite(rate.absolute + rate.relative)
    )
      throw new Error(`Damaged funding archive row: ${line.slice(0, 80)}`)
    last = rate.at
    return rate
  })
}

/** Join two copies of the same history. Where they overlap they must agree exactly. */
export function mergeRates(first: Rate[], second: Rate[]) {
  const all = new Map(first.map((r) => [r.at, r]))
  let shared = 0
  for (const r of second) {
    const known = all.get(r.at)
    if (known) {
      shared++
      if (Math.abs(known.relative - r.relative) > 1e-15)
        throw new Error('Two funding sources disagree')
    }
    all.set(r.at, known ?? r)
  }
  return { rates: [...all.values()].sort((a, b) => a.at - b.at), shared }
}

/**
 * Download five-minute quotes and keep only what a decision could use around each hour. Nothing
 * at or after `to` is requested for quotes or saved for funding.
 */
export async function collect(options: {
  folder: string
  kraken: Kraken
  to?: number
  /** Folder holding Kraken's extracted funding export, needed once for rates older than a year. */
  archive?: string
  say?: (line: string) => void
  parallel?: number
}) {
  const { folder, kraken, to = plan.exam, archive, say = () => {}, parallel = 8 } = options
  const from = plan.firstQuote
  const size = 2000 * bucket
  const starts = Array.from({ length: Math.ceil((to - from) / size) }, (_, k) => from + k * size)
  const length = (to - from) / hour + 1
  const contracts: Coverage[] = []
  // Find a wrong folder now instead of after the first download.
  const missing =
    archive && universe.find(({ symbol }) => !existsSync(join(archive, `${symbol}.csv`)))
  if (missing) throw new Error(`${missing.symbol}.csv is not in ${archive}`)

  for (const { symbol } of universe) {
    const pages = await pool(starts, parallel, async (at) => {
      const { text, ...page } = await kraken.page(symbol, at, Math.min(to, at + size) - 1)
      return { ...page, print: fingerprint(text) }
    })
    const quotes: Quote[] = []
    let tail = ''
    for (const page of pages) {
      if (page.quotes[0] && page.head === tail) page.quotes[0].fresh = false
      tail = page.tail
      quotes.push(...page.quotes)
    }
    const series = toHourly(symbol, quotes, from, length)
    saveHours(folder, series)
    if (symbol === universe[0].symbol)
      saveQuotes(
        folder,
        quotes.filter((q) => q.fresh && priced(q)),
      )

    const saved = existsSync(dataFiles(folder).funding(symbol)) ? loadFunding(folder, symbol) : []
    const exported = archive
      ? parseArchive(readFileSync(join(archive, `${symbol}.csv`), 'utf8'), symbol)
      : []
    const recent = await kraken.rates(symbol).catch(() => [])
    const merged = mergeRates(mergeRates(exported, saved).rates, recent)
    const rates = merged.rates.filter((r) => r.at < to)
    if (!rates.length || rates[0].at > plan.from - 91 * 86400)
      throw new Error(`Funding for ${symbol} does not reach back far enough. Use --funding.`)
    saveFunding(folder, symbol, rates)

    const last = quotes.at(-1)?.at ?? null
    // After a contract is withdrawn its later hours are not gaps.
    const live = last === null ? 0 : Math.min(length, Math.floor((last + bucket - from) / hour) + 1)
    const missing = (column: Float64Array, until: number) =>
      column.subarray(1, until).reduce((n, v) => n + (Number.isFinite(v) ? 0 : 1), 0)
    const inside = rates.filter((r) => r.at >= plan.from)
    const coverage: Coverage = {
      symbol,
      records: quotes.length,
      repeated: quotes.filter((q) => !q.fresh).length,
      empty: pages.reduce((n, p) => n + p.empty, 0),
      invalid: pages.reduce((n, p) => n + p.invalid, 0),
      firstAt: quotes[0]?.at ?? null,
      lastAt: last,
      hours: live,
      missingCloses: missing(series.bid, live),
      missingFills: missing(series.buy, Math.max(1, live - 1)),
      fundingHours: inside.length,
      fundingGaps: inside.length
        ? (inside[inside.length - 1].at - inside[0].at) / hour + 1 - inside.length
        : 0,
      source: fingerprint(pages.map((p) => p.print).join()),
    }
    contracts.push(coverage)
    say(
      `${symbol} ${coverage.records} quotes, ${coverage.missingCloses} hours without a close, ${coverage.missingFills} without a fill, ${coverage.fundingHours} funding hours (${merged.shared} cross-checked)`,
    )
  }
  const manifest: Manifest = { from, to, savedAt: new Date().toISOString(), contracts }
  save(dataFiles(folder).manifest, `${JSON.stringify(manifest, null, 1)}\n`)
  return manifest
}
