import { marketStale } from './market'
import type { AnnualStatement } from './valuation'

export type Point = { date: string; close: number; open?: number; high?: number; low?: number }
export type StockDetail = {
  symbol: string
  currency: 'USD' | 'CAD'
  history: Point[]
  disputed: boolean
  quote: { price: number; change: number | null; at: string } | null
  annual: {
    form: string
    end: string
    filed: string
    url: string
    rows: { label: string; value: number }[]
    history?: AnnualStatement[]
  } | null
}
const positive = (n: unknown) => typeof n === 'number' && Number.isFinite(n) && n > 0
export function parseStock(input: unknown) {
  const r = input as StockDetail
  if (
    !r ||
    !['USD', 'CAD'].includes(r.currency) ||
    !Array.isArray(r.history) ||
    r.history.length > 100 ||
    r.history.some(
      (b) =>
        !positive(b.close) ||
        !Number.isFinite(Date.parse(b.date)) ||
        (b.open !== undefined && (!positive(b.open) || !positive(b.low) || !positive(b.high))),
    )
  )
    throw new Error()
  if (
    r.quote &&
    (!positive(r.quote.price) ||
      !Number.isFinite(Date.parse(r.quote.at)) ||
      (r.quote.change !== null && !Number.isFinite(r.quote.change)))
  )
    throw new Error()
  const secIndex = /^https:\/\/www\.sec\.gov\/Archives\/edgar\/data\/\d+\/\d+\/[\d-]+-index\.htm$/
  if (
    r.annual &&
    (!secIndex.test(r.annual.url) ||
      !Array.isArray(r.annual.rows) ||
      r.annual.rows.some(
        (row) => !Number.isSafeInteger(row.value) || typeof row.label !== 'string',
      ) ||
      (r.annual.history !== undefined &&
        (!Array.isArray(r.annual.history) ||
          r.annual.history.length > 5 ||
          r.annual.history.some(
            (h) =>
              !h ||
              !secIndex.test(h.url) ||
              !Number.isFinite(Date.parse(h.end)) ||
              !Number.isFinite(Date.parse(h.filed)) ||
              !['10-K', '10-K/A'].includes(h.form) ||
              !h.metrics ||
              typeof h.metrics !== 'object' ||
              Object.values(h.metrics).some((v) => v !== undefined && !Number.isSafeInteger(v)),
          ))))
  )
    throw new Error()
  return r
}

/** The latest price that is less than seven days old: the live quote, or else the last close. */
export function currentPrice({ quote, history }: StockDetail, now: number) {
  if (quote && !marketStale(quote.at, now)) return quote.price
  const last = history.at(-1)
  return last && !marketStale(last.date, now) ? last.close : null
}
