import { setTimeout as wait } from 'node:timers/promises'
import { bucket, type Quote, type Rate } from './history.js'
import { hour } from './plan.js'

// Public market data only. There is no account, key or order endpoint in this file.
const charts = 'https://futures.kraken.com/api/charts/v1/analytics'
const rest = 'https://futures.kraken.com/derivatives/api/v3'
const pageRows = 2000

export type Book = { at: number; bids: [number, number][]; asks: [number, number][] }
export type Tick = { bid: number; ask: number }
export type Page = { quotes: Quote[]; head: string; tail: string; empty: number; invalid: number }

class Answered extends Error {
  constructor(readonly status: number) {
    super(`Kraken answered ${status}`)
  }
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null
const list = (v: unknown): unknown[] => {
  if (!Array.isArray(v)) throw new Error('Unexpected Kraken response')
  return v
}
const number = (v: unknown) => (v === null || v === undefined || v === '' ? Number.NaN : Number(v))
const seconds = (v: unknown) => {
  const at = Date.parse(String(v)) / 1000
  if (!Number.isFinite(at)) throw new Error('Unexpected Kraken time')
  return at
}

/** `head` and `tail` identify the first and last record so repeats can be spotted across pages. */
export function parsePage(body: unknown, from: number, to: number): Page {
  const result = isRecord(body) && isRecord(body.result) ? body.result : {}
  const data = isRecord(result.data) ? result.data : {}
  const times = list(result.timestamp).map(Number)
  const page: Page = { quotes: [], head: '', tail: '', empty: 0, invalid: 0 }
  if (!times.length) return page
  const sides = [data.bid, data.ask].map((side) => {
    if (!isRecord(side)) throw new Error('Unexpected Kraken response')
    const columns = Object.fromEntries(Object.entries(side).map(([k, v]) => [k, list(v)]))
    if (Object.values(columns).some((c) => c.length !== times.length))
      throw new Error('Kraken columns have different lengths')
    return columns
  })
  const [bids, asks] = sides
  const everything = sides.flatMap((side) => Object.values(side))
  let last = 0
  times.forEach((at, i) => {
    if (!Number.isInteger(at) || at % bucket || at <= last || at < from || at > to)
      throw new Error('Kraken times are out of order')
    last = at
    const signature = everything.map((column) => String(column[i])).join('|')
    const [bid, ask, sell, buy] = [
      bids.bestPrice?.[i],
      asks.bestPrice?.[i],
      bids.slippage1k?.[i],
      asks.slippage1k?.[i],
    ].map(number)
    if (!i) page.head = signature
    const fresh = signature !== page.tail
    page.tail = signature
    if (!(bid > 0) && !(ask > 0)) {
      page.empty++
      return
    }
    if (!(bid > 0 && ask > bid)) page.invalid++
    page.quotes.push({ at, bid, ask, buy, sell, fresh })
  })
  return page
}

/** Average price to trade `quantity` against the visible orders, or null when they run out. */
export function walk(levels: [number, number][], quantity: number) {
  let left = quantity
  let spent = 0
  for (const [price, size] of levels) {
    const part = Math.min(left, size)
    spent += part * price
    left -= part
    if (left <= quantity * 1e-9) return spent / quantity
  }
  return null
}

function parse(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    throw new Error('Unexpected Kraken response')
  }
}

export function createKraken(fetcher: typeof fetch = fetch, retryMs = 400) {
  async function read(url: string) {
    for (let attempt = 1; ; attempt++) {
      try {
        const response = await fetcher(url, {
          signal: AbortSignal.timeout(15000),
          redirect: 'error',
          cache: 'no-store',
        })
        if (response.ok) return await response.text()
        throw new Answered(response.status)
      } catch (error) {
        const status = error instanceof Answered ? error.status : null
        if (status && status < 500 && status !== 429) throw error
        if (attempt === 4)
          throw status ? error : new Error('Kraken could not be reached', { cause: error })
        await wait(retryMs * 2 ** attempt)
      }
    }
  }
  const json = async (url: string) => parse(await read(url))

  return {
    /** One page of up to 2,000 completed five-minute records, with its raw text for fingerprinting. */
    async page(symbol: string, from: number, to: number, interval = bucket) {
      const text = await read(
        `${charts}/${symbol}/orderbook?since=${from}&to=${to}&interval=${interval}`,
      )
      return { text, ...parsePage(parse(text), from, to) }
    },
    /** Completed five-minute quotes for a short recent range. */
    async quotes(symbol: string, from: number, to: number, interval = bucket) {
      const all: Quote[] = []
      let tail = ''
      for (let at = from; at < to; at += pageRows * interval) {
        const end = Math.min(to, at + pageRows * interval) - 1
        const page = await this.page(symbol, at, end, interval)
        if (page.quotes[0] && page.head === tail) page.quotes[0].fresh = false
        tail = page.tail
        all.push(...page.quotes)
      }
      return all
    },
    /** The last quote of every completed hour, which reaches much further back in one request. */
    hourly(symbol: string, from: number, to: number) {
      return this.quotes(symbol, from, to, hour)
    },
    /** Every published hourly rate Kraken still serves, about one year. */
    async rates(symbol: string): Promise<Rate[]> {
      const body = await json(`${rest}/historical-funding-rates?symbol=${symbol}`)
      return list(isRecord(body) ? body.rates : null).map((row) => {
        if (!isRecord(row)) throw new Error('Unexpected Kraken funding')
        return {
          at: seconds(row.timestamp),
          absolute: number(row.fundingRate),
          relative: number(row.relativeFundingRate),
        }
      })
    },
    /** The last few days of hourly rates in a small response. A bucket ends on the rate it set. */
    async recentRates(symbol: string, from: number): Promise<Rate[]> {
      const body = await json(`${charts}/${symbol}/funding?since=${from}&interval=${hour}`)
      const result = isRecord(body) && isRecord(body.result) ? body.result : {}
      const data = isRecord(result.data) ? result.data : {}
      const absolute = list(data.rate)
      const relative = list(data.relativeRate)
      return list(result.timestamp).map((ms, i) => ({
        at: Number(ms) / 1000,
        absolute: number(list(absolute[i])[3]),
        relative: number(list(relative[i])[3]),
      }))
    },
    async book(symbol: string): Promise<Book> {
      const body = await json(`${rest}/orderbook?symbol=${symbol}`)
      const book = isRecord(body) && isRecord(body.orderBook) ? body.orderBook : {}
      const levels = (side: unknown) =>
        list(side).map((row) => {
          const [price, size] = list(row).map(Number)
          if (!(price > 0 && size > 0)) throw new Error('Unexpected Kraken order book')
          return [price, size] as [number, number]
        })
      return {
        at: seconds(isRecord(body) ? body.serverTime : null),
        bids: levels(book.bids).sort((a, b) => b[0] - a[0]),
        asks: levels(book.asks).sort((a, b) => a[0] - b[0]),
      }
    },
    async ticks(): Promise<{ at: number; prices: Map<string, Tick> }> {
      const body = await json(`${rest}/tickers`)
      if (!isRecord(body)) throw new Error('Unexpected Kraken response')
      const prices = new Map<string, Tick>()
      for (const row of list(body.tickers)) {
        if (!isRecord(row) || row.suspended === true) continue
        const [bid, ask] = [number(row.bid), number(row.ask)]
        if (bid > 0 && ask > bid) prices.set(String(row.symbol), { bid, ask })
      }
      return { at: seconds(body.serverTime), prices }
    },
  }
}

export type Kraken = ReturnType<typeof createKraken>
