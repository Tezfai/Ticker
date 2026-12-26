import { createHash } from 'node:crypto'
import {
  closeSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  statSync,
  truncateSync,
  writeFileSync,
  writeSync,
} from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gunzipSync, gzipSync } from 'node:zlib'
import { addFunding, emptySeries, type Quote, type Rate, type Series } from './history.js'
import { costs, hour, limits, plan, scoring, universe } from './plan.js'
import type { Rule } from './rules.js'

/** Git-ignored. Raw prices, results and the paper log never leave this folder. */
export const quantFolder = fileURLToPath(
  new URL('../../../../private-data/trading-agent/', import.meta.url),
)

export const fingerprint = (value: string | Buffer) =>
  createHash('sha256').update(value).digest('hex').slice(0, 16)

/** Write beside the target first, so an interrupted save cannot leave half a file. */
export function save(file: string, content: string | Buffer) {
  mkdirSync(dirname(file), { recursive: true })
  const draft = `${file}.tmp`
  writeFileSync(draft, content)
  renameSync(draft, file)
}

export function saveTable(file: string, columns: string[], rows: number[][]) {
  const text = [
    columns.join(','),
    ...rows.map((row) => row.map((v) => (Number.isFinite(v) ? String(v) : '')).join(',')),
  ].join('\n')
  save(file, gzipSync(text))
  return fingerprint(text)
}

export function loadTable(file: string) {
  const text = gunzipSync(readFileSync(file)).toString('utf8')
  const [header, ...lines] = text.split('\n')
  const columns = header.split(',')
  const rows = lines.map((line) => line.split(',').map((v) => (v === '' ? Number.NaN : Number(v))))
  if (rows.some((row) => row.length !== columns.length)) throw new Error(`Damaged table: ${file}`)
  return { rows, print: fingerprint(text) }
}

const hourColumns = ['hour', 'bid', 'ask', 'fillAt', 'fillBid', 'fillAsk', 'buy', 'sell']
const prices = ['bid', 'ask', 'fillAt', 'fillBid', 'fillAsk', 'buy', 'sell'] as const

const files = (folder: string) => ({
  hours: (symbol: string) => join(folder, 'data', 'hours', `${symbol}.csv.gz`),
  funding: (symbol: string) => join(folder, 'data', 'funding', `${symbol}.csv.gz`),
  quotes: join(folder, 'data', 'btc-5min.csv.gz'),
  manifest: join(folder, 'data', 'manifest.json'),
})

export { files as dataFiles }

export function saveHours(folder: string, s: Series) {
  const rows = Array.from(s.bid, (_, i) => [s.start + i * hour, ...prices.map((key) => s[key][i])])
  return saveTable(files(folder).hours(s.symbol), hourColumns, rows)
}
export const saveFunding = (folder: string, symbol: string, rates: Rate[]) =>
  saveTable(
    files(folder).funding(symbol),
    ['at', 'absolute', 'relative'],
    rates.map((r) => [r.at, r.absolute, r.relative]),
  )
export const loadFunding = (folder: string, symbol: string): Rate[] =>
  loadTable(files(folder).funding(symbol)).rows.map(([at, absolute, relative]) => ({
    at,
    absolute,
    relative,
  }))
export const saveQuotes = (folder: string, quotes: Quote[]) =>
  saveTable(
    files(folder).quotes,
    ['at', 'bid', 'ask', 'buy', 'sell'],
    quotes.map((q) => [q.at, q.bid, q.ask, q.buy, q.sell]),
  )

/** One coin's saved hours and funding up to `to`. Anything later is refused, not trimmed. */
export function loadCoin(folder: string, symbol: string, to: number = plan.exam) {
  const table = loadTable(files(folder).hours(symbol))
  const funding = loadTable(files(folder).funding(symbol))
  const length = (to - plan.firstQuote) / hour + 1
  const s = emptySeries(symbol, plan.firstQuote, length)
  if (table.rows.length !== length) throw new Error('Saved history has the wrong length')
  table.rows.forEach(([at, ...values], i) => {
    if (at !== s.start + i * hour) throw new Error('Saved history is out of order')
    values.forEach((v, k) => {
      s[prices[k]][i] = v
    })
  })
  const rates = funding.rows.map(([at, absolute, relative]) => ({ at, absolute, relative }))
  if (rates.some((r) => r.at >= to)) throw new Error('Saved funding runs past the test period')
  return { series: addFunding(s, rates), rates, prints: [table.print, funding.print] }
}

/** Everything the research run needs, under the same limit. */
export function loadHistory(folder: string, to: number = plan.exam) {
  const all = universe.map(({ symbol }) => loadCoin(folder, symbol, to))
  // Older rates only warm up the study's 90-day comparison.
  const calendar = new Set(all.flatMap((x) => x.rates.map((r) => r.at)))
  const prints = all.flatMap((x) => x.prints)
  const quotes = loadTable(files(folder).quotes)
  prints.push(quotes.print)
  if (quotes.rows.some(([at]) => at >= to)) throw new Error('Saved quotes run past the test period')
  return {
    all: all.map((x) => x.series),
    rates: new Map(all.map((x) => [x.series.symbol, x.rates])),
    calendar,
    quotes: quotes.rows.map(
      ([at, bid, ask, buy, sell]): Quote => ({
        at,
        bid,
        ask,
        buy,
        sell,
        fresh: true,
      }),
    ),
    print: fingerprint(prints.join()),
  }
}
export type History = ReturnType<typeof loadHistory>

export function readJson(file: string): unknown {
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null
}

export const sizeOf = (file: string) => (existsSync(file) ? statSync(file).size : 0)

/** Someone else wrote to the file since it was read. */
export class Changed extends Error {}

/**
 * Add whole lines in one write and wait for the disk. When `expected` is given and the file has a
 * different size, nothing is written, so two processes cannot both record the same event.
 */
export function appendLines(file: string, entries: object[], expected?: number) {
  mkdirSync(dirname(file), { recursive: true })
  if (expected !== undefined && sizeOf(file) !== expected) throw new Changed('Log changed')
  const handle = openSync(file, 'a')
  try {
    writeSync(handle, entries.map((e) => `${JSON.stringify(e)}\n`).join(''))
    fsyncSync(handle)
  } finally {
    closeSync(handle)
  }
  return sizeOf(file)
}

/**
 * Read a log back. A crash can leave an unfinished last line, which was never acted on, so it is
 * cut off. Damage anywhere else throws, because guessing at the missing part would be worse.
 */
export function readLines(file: string) {
  if (!existsSync(file)) return { entries: [] as unknown[], size: 0 }
  const bytes = readFileSync(file)
  const end = bytes.lastIndexOf(10) + 1
  if (end < bytes.length) truncateSync(file, end)
  const entries = bytes
    .subarray(0, end)
    .toString('utf8')
    .split('\n')
    .filter(Boolean)
    .map((line): unknown => JSON.parse(line))
  return { entries, size: end }
}

export type LedgerEntry = {
  at: string
  event: 'registered' | 'scored' | 'note' | 'exam'
  trial?: string
  [key: string]: unknown
}

/** Append-only record of every trial. Nothing here edits or removes a line. */
export function createLedger(folder: string, clock = Date.now) {
  const file = join(folder, 'reports', 'trials.jsonl')
  const read = () => readLines(file).entries as LedgerEntry[]
  const append = (entry: Omit<LedgerEntry, 'at'>) =>
    void appendLines(file, [{ at: new Date(clock()).toISOString(), ...entry }])
  return {
    read,
    append,
    trials: () => new Set(read().flatMap((e) => (e.event === 'registered' ? [e.trial] : []))).size,
    /** The same frozen inputs keep their trial. Any change becomes a new one. */
    register(kind: 'strategy' | 'study', id: string, version: number, print: string) {
      const known = read().find((e) => e.event === 'registered' && e.fingerprint === print)
      if (known?.trial) return known.trial
      const parent = read().findLast((e) => e.event === 'registered' && e.id === id)?.trial ?? null
      const trial = `T${String(this.trials() + 1).padStart(2, '0')}`
      append({ event: 'registered', trial, kind, id, version, parent, fingerprint: print })
      return trial
    },
  }
}

export const frozenInputs = (id: string, version: number, settings: Rule['settings'] | object) =>
  fingerprint(
    JSON.stringify({
      id,
      version,
      settings,
      universe: universe.map((c) => c.symbol),
      plan,
      costs,
      limits,
      scoring,
    }),
  )
