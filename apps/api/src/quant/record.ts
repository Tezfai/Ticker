import { existsSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import { bucket, emptySeries, type Rate, type Series, toHourly } from './history.js'
import type { Kraken } from './kraken.js'
import { hour } from './plan.js'
import { appendLines, readLines } from './store.js'

// The prices and funding of followed strategies, kept hour by hour. Kraken serves funding for about
// a year and quotes in small pages, so a long run would otherwise lose its first months of funding
// and download everything again after each restart.

const day = 86400
const pageRows = 2000
/** Downloaded and saved in parts, so an interrupted catch-up continues where it stopped. */
const part = 30 * day
/** A complete hour is final after two days. One with gaps gets two weeks to be filled in. */
const settledAfter = 2 * day
const givenUpAfter = 14 * day
/** Saved about once a day instead of every hour. */
const batch = 24

const columns = [
  'bid',
  'ask',
  'fillAt',
  'fillBid',
  'fillAsk',
  'buy',
  'sell',
  'funding',
  'rate',
] as const satisfies (keyof Series)[]

export function createRecord(folder: string, kraken: Kraken, say?: (line: string) => void) {
  const known = new Map<string, Map<number, number[]>>()
  const fileOf = (symbol: string) => join(folder, 'follow', 'prices', `${symbol}.jsonl`)

  function load(symbol: string) {
    const found = known.get(symbol)
    if (found) return found
    const rows = new Map<number, number[]>()
    const file = fileOf(symbol)
    try {
      for (const line of readLines(file).entries) {
        if (!Array.isArray(line) || line.length !== columns.length + 1)
          throw new Error('unexpected line')
        const [at, ...values] = line.map((v) => (v === null ? Number.NaN : Number(v)))
        // The first version of an hour stands, so a result never changes afterwards.
        if (!rows.has(at)) rows.set(at, values)
      }
    } catch (error) {
      // These are copies of public prices. Set the damaged file aside and download them again.
      rows.clear()
      if (existsSync(file)) renameSync(file, `${file}.damaged`)
      say?.(`Saved prices of ${symbol} could not be read: ${error}`)
    }
    known.set(symbol, rows)
    return rows
  }

  async function funding(symbol: string, from: number) {
    const all: Rate[] = []
    for (let at = from; ; ) {
      const page = await kraken.recentRates(symbol, at)
      all.push(...page)
      const next = page.at(-1)?.at
      if (page.length < pageRows || next === undefined || next <= at) return all
      at = next
    }
  }

  return {
    /** Every hour from `from` to `to`. `now` is the last hour whose closing quotes are complete. */
    async hours(symbol: string, from: number, to: number, now: number): Promise<Series> {
      const rows = load(symbol)
      const series = emptySeries(symbol, from, (to - from) / hour + 1)
      const put = (at: number, values: number[]) =>
        columns.forEach((key, k) => {
          series[key][(at - from) / hour] = values[k]
        })
      let at = from
      for (let row = rows.get(at); row && at <= to; row = rows.get(at)) {
        put(at, row)
        at += hour
      }
      if (at > to) return series
      const rates = new Map((await funding(symbol, at)).map((r) => [r.at, r]))
      let keep = true
      while (at <= to) {
        const end = Math.min(to, at + part)
        // One record more than an hour needs, so a repeated first one can be recognised.
        const quotes = await kraken.quotes(symbol, at - 4 * bucket, end)
        const seen = toHourly(symbol, quotes, at, (end - at) / hour + 1)
        const fresh: [number, ...number[]][] = []
        for (let i = 0; at + i * hour <= end; i++) {
          const t = at + i * hour
          // The price after the last hour of a part belongs to the next part.
          if (t === end && end < to) break
          const rate = rates.get(t)
          const values = columns.map((key) =>
            key === 'funding'
              ? (rate?.absolute ?? Number.NaN)
              : key === 'rate'
                ? (rate?.relative ?? Number.NaN)
                : seen[key][i],
          )
          put(t, values)
          const age = now - t
          keep &&= t < to && age >= (values.every(Number.isFinite) ? settledAfter : givenUpAfter)
          if (keep) fresh.push([t, ...values])
        }
        const added = fresh.filter(([t]) => !rows.has(t))
        if (added.length >= batch) {
          appendLines(fileOf(symbol), added)
          for (const [t, ...values] of added) rows.set(t, values)
        }
        at = end === to ? to + hour : end
      }
      return series
    },
  }
}
