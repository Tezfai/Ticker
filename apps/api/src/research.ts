import { setTimeout as wait } from 'node:timers/promises'
import markets from '@ticker/catalog/markets.json' with { type: 'json' }
import { z } from 'zod'
import { issuers } from './filings.js'

const minute = 60000
const day = 1440 * minute
const date = z.iso.date()
const positive = z.coerce.number().positive()
const fact = z.object({
  form: z.enum(['10-K', '10-K/A']),
  end: date,
  start: date.optional(),
  filed: date,
  val: z.number().int(),
  accn: z.string().regex(/^\d{10}-\d{2}-\d{6}$/),
})
const metrics = [
  ['Assets', 'Assets'],
  ['Liabilities', 'Liabilities'],
  ['Net income', 'NetIncomeLoss'],
  ['Revenue', 'RevenueFromContractWithCustomerExcludingAssessedTax', 'Revenues', 'SalesRevenueNet'],
  ['Operating cash flow', 'NetCashProvidedByUsedInOperatingActivities'],
]

export function annualFacts(raw: unknown, cik: number) {
  const response = z
    .object({
      cik: z.coerce.number(),
      facts: z.object({ 'us-gaap': z.record(z.string(), z.unknown()) }),
    })
    .parse(raw)
  if (response.cik !== cik) throw new Error('Issuer mismatch')
  const entries = metrics.flatMap(([label, ...names]) =>
    names.flatMap((name) => {
      const units = z
        .object({ units: z.object({ USD: z.array(z.unknown()) }) })
        .safeParse(response.facts['us-gaap'][name])
      if (!units.success) return []
      return units.data.units.USD.flatMap((value) => {
        const parsed = fact.safeParse(value)
        if (!parsed.success) return []
        const item = parsed.data
        if (label === 'Assets' || label === 'Liabilities') {
          if (item.start) return []
        } else {
          if (!item.start) return []
          const duration = (Date.parse(item.end) - Date.parse(item.start)) / day
          if (duration < 350 || duration > 375) return []
        }
        return [{ label, ...item }]
      })
    }),
  )
  const latest = entries.sort(
    (a, b) => b.end.localeCompare(a.end) || b.filed.localeCompare(a.filed),
  )[0]
  if (!latest) return null
  const rows = metrics.flatMap(([label]) => {
    const matches = entries.filter(
      (e) => e.label === label && e.end === latest.end && e.accn === latest.accn,
    )
    const values = new Set(matches.map((e) => e.val))
    return values.size === 1 ? [{ label, value: matches[0].val }] : []
  })
  if (!rows.length) return null
  return {
    rows,
    end: latest.end,
    filed: latest.filed,
    form: latest.form,
    url: `https://www.sec.gov/Archives/edgar/data/${cik}/${latest.accn.replaceAll('-', '')}/${latest.accn}-index.htm`,
  }
}

const bar = z.object({
  '1. open': positive,
  '2. high': positive,
  '3. low': positive,
  '4. close': positive,
})
type Point = { date: string; close: number; open?: number; low?: number; high?: number }
export function dailyBars(raw: unknown, symbol: string): Point[] {
  const response = z
    .object({
      'Meta Data': z.object({ '2. Symbol': z.string() }),
      'Time Series (Daily)': z.record(z.string(), z.unknown()),
    })
    .parse(raw)
  if (response['Meta Data']['2. Symbol'].toUpperCase() !== symbol)
    throw new Error('Wrong instrument')
  return Object.entries(response['Time Series (Daily)'])
    .flatMap(([d, item]) => {
      const line = bar.safeParse(item)
      if (!line.success || !date.safeParse(d).success) return []
      const { '1. open': open, '2. high': high, '3. low': low, '4. close': close } = line.data
      if (low > Math.min(open, close) || high < Math.max(open, close)) return []
      return [{ date: d, open, high, low, close }]
    })
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(-100)
}
function fxSeries(raw: unknown, symbol: string): Point[] {
  const key = `FX${symbol}`
  const row = z.object({ d: date, [key]: z.object({ v: positive }) })
  return z
    .object({ observations: z.array(z.unknown()) })
    .parse(raw)
    .observations.flatMap((entry) => {
      const parsed = row.safeParse(entry)
      return parsed.success && typeof parsed.data.d === 'string'
        ? [{ date: parsed.data.d, close: (parsed.data[key] as { v: number }).v }]
        : []
    })
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(-90)
}

type Keys = { alpha?: string; finn?: string; twelve?: string; contact?: string }
export const instruments = [
  ...issuers.map((x) => x.symbol),
  ...Object.keys(markets.Canada),
  ...Object.keys(markets.FX),
]
export const boards = ['USD', 'CAD', 'FX'] as const
type Board = (typeof boards)[number]
const usQuote = z.object({
  c: z.number().positive(),
  t: z.number().positive().int(),
  dp: z.number().min(-100).nullable(),
  pc: z.number().optional().nullable(),
  o: z.number().optional().nullable(),
})

const sessionDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' })
type Samples = { session: string; last: number; prices: number[] }

// The daily high and low have no event times. Plot only known chronological prices.
function sampleQuote(previous: Samples | undefined, quote: z.infer<typeof usQuote>): Samples {
  const session = sessionDate.format(quote.t * 1000)
  if (previous && previous.last > quote.t) throw new Error('Out-of-order quote')
  const prices =
    previous?.session === session
      ? previous.prices.slice(0, previous.last === quote.t ? -1 : undefined)
      : [quote.pc, quote.o].filter(
          (value): value is number => typeof value === 'number' && value > 0,
        )
  prices.push(quote.c)
  return { session, last: quote.t, prices: prices.slice(-30) }
}

export function createResearch(keys: Keys, fetcher = fetch, clock = Date.now) {
  const samples = new Map<string, Samples>()
  const cache = new Map<string, { next: number; promise: Promise<unknown> }>()
  const calls = new Map<string, number[]>()
  let alphaAt = 0
  let secAt = 0
  let finnAt = 0
  let finnResume = 0
  // Independent process budgets. Failed requests still count. Never retry a rejected call automatically.
  function spend(provider: string, perMinute: number, perDay: number) {
    const now = clock()
    const times = (calls.get(provider) ?? []).filter((t) => now - t < day)
    if (times.length >= perDay || times.filter((t) => now - t < minute).length >= perMinute)
      return false
    calls.set(provider, [...times, now])
    return true
  }
  async function read<T>(id: string, ttl: number, fn: () => Promise<T>): Promise<T | null> {
    const saved = cache.get(id)
    if (saved && clock() < saved.next) return saved.promise as Promise<T | null>
    const state = {
      next: clock() + ttl,
      promise: fn().catch(() => {
        state.next = clock() + minute
        return null
      }),
    }
    cache.set(id, state)
    return state.promise
  }
  async function json(url: string, headers: Record<string, string> = {}) {
    const r = await fetcher(url, {
      headers,
      signal: AbortSignal.timeout(10000),
      redirect: 'error',
      cache: 'no-store',
    })
    if (r.status === 429 && url.startsWith('https://finnhub.io/')) {
      const delay = Number(r.headers.get('retry-after'))
      finnResume = clock() + (Number.isSafeInteger(delay) && delay > 60 ? delay * 1000 : minute)
    }
    if (!r.ok) throw new Error()
    return r.json()
  }
  // Share quote reads with the detail screen. A list request never fetches US candles or filings.
  function usPrice(symbol: string) {
    return read(`quote:${symbol}`, 5 * minute, async () => {
      if (!keys.finn || clock() < finnResume || !spend('finn', 30, 5000)) throw new Error()
      const start = Math.max(clock(), finnAt)
      finnAt = start + 60
      await wait(Math.max(0, start - clock()))
      if (clock() < finnResume) throw new Error()
      const q = usQuote.parse(
        await json(`https://finnhub.io/api/v1/quote?symbol=${symbol}`, {
          'X-Finnhub-Token': keys.finn,
        }),
      )
      if (q.t * 1000 > clock() + minute) throw new Error()
      const series = sampleQuote(samples.get(symbol), q)
      samples.set(symbol, series)
      return {
        price: q.c,
        change: q.dp,
        at: new Date(q.t * 1000).toISOString(),
        trend: series.prices,
      }
    })
  }
  async function detail(symbol: string) {
    if (!instruments.includes(symbol)) throw new Error('Unsupported instrument')
    const issuer = issuers.find((x) => x.symbol === symbol)
    const fx = Object.hasOwn(markets.FX, symbol)
    const tdSymbol = fx ? `${symbol.slice(0, 3)}/CAD` : symbol
    const [history, quote, annual, reference] = await Promise.all([
      read(
        `daily:${symbol}`,
        Object.hasOwn(markets.Canada, symbol) ? day : 6 * 60 * minute,
        async () => {
          if (fx)
            return fxSeries(
              await json(
                `https://www.bankofcanada.ca/valet/observations/FX${symbol}/json?recent=90`,
              ),
              symbol,
            )
          if (!keys.alpha || !spend('alpha', 6, 25)) throw new Error()
          const start = Math.max(clock(), alphaAt)
          alphaAt = start + 1250
          await wait(Math.max(0, start - clock()))
          return dailyBars(
            await json(
              `https://www.alphavantage.co/query?function=TIME_SERIES_DAILY&symbol=${symbol}&apikey=${encodeURIComponent(keys.alpha)}`,
            ),
            symbol,
          )
        },
      ),
      issuer && keys.finn ? usPrice(symbol) : null,
      issuer && keys.contact
        ? read(`facts:${symbol}`, 6 * 60 * minute, async () => {
            if (!spend('sec', 30, 1500)) throw new Error()
            const start = Math.max(clock(), secAt)
            secAt = start + 500
            await wait(Math.max(0, start - clock()))
            const cik = String(issuer.cik).padStart(10, '0')
            return annualFacts(
              await json(`https://data.sec.gov/api/xbrl/companyfacts/CIK${cik}.json`, {
                'User-Agent': `Ticker development ${keys.contact}`,
              }),
              issuer.cik,
            )
          })
        : null,
      // Twelve Data Basic is non-display. Compare same-day observations internally only.
      (issuer || fx) && keys.twelve
        ? read(`check:${symbol}`, 6 * 60 * minute, async () => {
            if (!spend('twelve', 8, 800)) throw new Error()
            const data = await json(
              `https://api.twelvedata.com/time_series?interval=1day&outputsize=5&symbol=${encodeURIComponent(tdSymbol)}`,
              { Authorization: `apikey ${keys.twelve}` },
            )
            const ref = z
              .object({
                meta: z.object({ symbol: z.literal(tdSymbol) }),
                values: z.array(z.object({ datetime: date, close: positive })),
              })
              .parse(data)
            return ref.values
          })
        : null,
    ])
    const last = history?.at(-1)
    const same = reference?.find((x) => x.datetime === last?.date)
    // Withhold a grossly inconsistent series. FX daily averages and closes naturally differ.
    const disputed = !!(last && same && Math.abs(same.close / last.close - 1) > 0.1)
    return {
      symbol,
      currency: issuer ? 'USD' : 'CAD',
      history: disputed ? [] : (history ?? []),
      quote,
      annual,
      disputed,
    }
  }
  async function list(market: Board) {
    if (market === 'USD') {
      const rows = await Promise.all(
        issuers.map(async ({ symbol }) => {
          const quote = await usPrice(symbol)
          return quote && { symbol, ...quote }
        }),
      )
      return { market, source: 'Finnhub', rows: rows.filter((r) => r !== null) }
    }
    const fx = market === 'FX'
    const rows = await Promise.all(
      Object.keys(fx ? markets.FX : markets.Canada).map(async (symbol) => {
        const { history } = await detail(symbol)
        const last = history.at(-1)
        if (!last) return null
        const previous = history.at(-2)
        return {
          symbol,
          at: last.date,
          price: last.close,
          change: previous ? ((last.close - previous.close) / previous.close) * 100 : null,
          trend: history.map((p) => p.close),
        }
      }),
    )
    return {
      market,
      source: fx ? 'Bank of Canada' : 'Alpha Vantage',
      rows: rows.filter((r) => r !== null),
    }
  }
  async function cachedHistory(symbol: string): Promise<Point[] | null> {
    const saved = cache.get(`daily:${symbol}`)
    if (!saved || clock() >= saved.next) return null
    const resolved = (await saved.promise) as Point[] | null
    return Array.isArray(resolved) ? resolved : null
  }
  return Object.assign(detail, { list, cachedHistory })
}
export type ResearchSource = ReturnType<typeof createResearch>
