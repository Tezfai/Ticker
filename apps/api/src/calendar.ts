import { setTimeout as wait } from 'node:timers/promises'
import markets from '@ticker/catalog/markets.json' with { type: 'json' }
import { z } from 'zod'
import { issuers } from './filings.js'
import { releases } from './releases.js'
import type { ResearchSource } from './research.js'
import { createShelf, type Shelf } from './shelf.js'

const dayMs = 86400000
const isoDay = z.iso.date()
const reportDay = z.object({ date: isoDay, reported: z.boolean() })
type ReportDay = z.infer<typeof reportDay>
/** What one download said, kept under its ticker, or under `all` for the list of every company. */
export const datesEntry = z.object({
  at: z.number().int().positive(),
  days: z.array(reportDay.extend({ ticker: z.string() })).max(200),
})

/**
 * Both calendars list the Canadian companies under their New York tickers. CN trades there as CNI,
 * because CNR is a coal company.
 */
const abroad: Record<string, string> = { 'CNR.TRT': 'CNI' }
export const listings = [
  ...issuers.map(({ symbol }) => ({ symbol, ticker: symbol, home: symbol.replace('.B', '.A') })),
  ...Object.keys(markets.Canada).map((symbol) => ({
    symbol,
    ticker: abroad[symbol] ?? symbol.replace('.TRT', ''),
    /** Finnhub may answer under a company's main listing, such as RY.TO for RY. */
    home: symbol.replace('.TRT', '.TO'),
  })),
]

/** Finnhub's answer for one company. A report with a result has happened. */
export function finnhubDays(raw: unknown, names: string[]): ReportDay[] {
  return z
    .object({ earningsCalendar: z.array(z.unknown()) })
    .parse(raw)
    .earningsCalendar.flatMap((row) => {
      const parsed = z
        .object({ symbol: z.enum(names), date: isoDay, epsActual: z.number().nullish() })
        .safeParse(row)
      if (!parsed.success) return []
      return [{ date: parsed.data.date, reported: typeof parsed.data.epsActual === 'number' }]
    })
}

/** Alpha Vantage's list. Some names hold commas and quotes, so find the date, not the column. */
export function alphaDays(csv: string, wanted: string[]) {
  const [head, ...lines] = csv.trim().split(/\r?\n/)
  if (!head.startsWith('symbol,name,reportDate')) throw new Error('Not a calendar')
  return lines.flatMap((line) => {
    const ticker = line.slice(0, line.indexOf(',')).replace('-', '.')
    const date = line.match(/,(\d{4}-\d{2}-\d{2}),\d{4}-\d{2}-\d{2},/)?.[1]
    return wanted.includes(ticker) && isoDay.safeParse(date).success && date
      ? [{ ticker, date, reported: false }]
      : []
  })
}

const apart = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / dayMs

/**
 * The next report, as a range where the two sources disagree. Neither says whether the company has
 * confirmed a date, so the wider answer is the honest one.
 */
export function nextReport(first: ReportDay[], second: string | undefined, today: string) {
  // The second source can still list a report that the first has already seen published.
  const other =
    second && !first.some((x) => x.reported && apart(x.date, second) <= 45) ? second : undefined
  const single = { sources: ['Alpha Vantage'] }
  const open = first.filter((x) => !x.reported).map((x) => x.date)
  for (const date of open.sort()) {
    const match = other && apart(date, other) <= 21 ? other : undefined
    const [from, to] = [date, match ?? date].sort()
    if (to < today) continue
    if (!match && other && other >= today && other < date)
      return { from: other, to: other, ...single }
    return { from, to, sources: ['Finnhub', ...(match ? ['Alpha Vantage'] : [])] }
  }
  return other && other >= today ? { from: other, to: other, ...single } : null
}

const newYork = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' })
const addDays = (date: string, days: number) =>
  new Date(Date.parse(date) + days * dayMs).toISOString().slice(0, 10)

/** Expected company results and official economic dates. Always for every company at once. */
export function createCalendar({
  research,
  shelf = createShelf(null, datesEntry),
  clock = Date.now,
  pause = 3500,
}: {
  research: Pick<ResearchSource, 'reportDates' | 'reportList'>
  shelf?: Shelf<z.infer<typeof datesEntry>>
  clock?: () => number
  /** Between two downloads. At 3.5 seconds, 17 a minute stay clear of the limit of 20. */
  pause?: number
}) {
  const tickers = listings.map((x) => x.ticker)
  const failed = new Map<string, number>()
  let gathering = false
  const due = (key: string) => {
    const now = clock()
    return now - (shelf.get(key)?.at ?? 0) >= dayMs && now - (failed.get(key) ?? 0) >= dayMs / 24
  }
  async function gather() {
    const today = newYork.format(clock())
    const get = {
      all: async () => alphaDays(await research.reportList(), tickers),
      one: async (ticker: string) =>
        finnhubDays(
          await research.reportDates(ticker, addDays(today, -30), addDays(today, 120)),
          listings.flatMap((x) => (x.ticker === ticker ? [ticker, x.home] : [])),
        ).map((x) => ({ ticker, ...x })),
    }
    for (const key of ['all', ...tickers].filter(due)) {
      try {
        const days = await (key === 'all' ? get.all() : get.one(key))
        shelf.set(key, { at: clock(), days })
      } catch {
        // The last answer stays in use. Try again in an hour.
        failed.set(key, clock())
      }
      if (key !== 'all') await wait(pause)
    }
  }
  return () => {
    if (!gathering && ['all', ...tickers].some(due)) {
      gathering = true
      gather().finally(() => {
        gathering = false
      })
    }
    const today = newYork.format(clock())
    /** After two weeks without a new download, a date says too little. */
    const fresh = (key: string) => {
      const entry = shelf.get(key)
      return entry && clock() - entry.at < 14 * dayMs ? entry : undefined
    }
    const list = fresh('all')?.days ?? []
    const companies = listings.flatMap(({ symbol, ticker }) => {
      const next = nextReport(
        fresh(ticker)?.days ?? [],
        list.find((x) => x.ticker === ticker && x.date >= addDays(today, -21))?.date,
        today,
      )
      return next ? [{ symbol, ...next }] : []
    })
    return {
      companies,
      releases: releases.filter((x) => x.date >= today),
      warming: gathering && tickers.some((ticker) => !shelf.get(ticker)),
    }
  }
}
export type CalendarService = ReturnType<typeof createCalendar>
