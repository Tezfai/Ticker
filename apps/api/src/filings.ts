import { setTimeout as sleep } from 'node:timers/promises'
import { z } from 'zod'

// CIKs checked against sec.gov/files/company_tickers.json on 2026-12-23.
// `before` is the registration that holds a company's annual reports from before it moved.
export const issuers: { symbol: string; company: string; cik: number; before?: number }[] = [
  { symbol: 'AAPL', company: 'Apple', cik: 320193 },
  { symbol: 'NVDA', company: 'NVIDIA', cik: 1045810 },
  { symbol: 'MSFT', company: 'Microsoft', cik: 789019 },
  { symbol: 'AMZN', company: 'Amazon', cik: 1018724 },
  { symbol: 'GOOGL', company: 'Alphabet', cik: 1652044 },
  { symbol: 'TSLA', company: 'Tesla', cik: 1318605 },
  { symbol: 'META', company: 'Meta Platforms', cik: 1326801 },
  { symbol: 'AMD', company: 'Advanced Micro Devices', cik: 2488 },
  { symbol: 'BRK.B', company: 'Berkshire Hathaway', cik: 1067983 },
  { symbol: 'AVGO', company: 'Broadcom', cik: 1730168 },
  { symbol: 'COST', company: 'Costco', cik: 909832 },
  { symbol: 'DIS', company: 'Walt Disney', cik: 1744489 },
  { symbol: 'JPM', company: 'JPMorgan Chase', cik: 19617 },
  { symbol: 'JNJ', company: 'Johnson & Johnson', cik: 200406 },
  { symbol: 'KO', company: 'Coca-Cola', cik: 21344 },
  { symbol: 'LLY', company: 'Eli Lilly', cik: 59478 },
  { symbol: 'MA', company: 'Mastercard', cik: 1141391 },
  { symbol: 'NEE', company: 'NextEra Energy', cik: 753308 },
  { symbol: 'NFLX', company: 'Netflix', cik: 1065280 },
  { symbol: 'PLD', company: 'Prologis', cik: 1045609 },
  { symbol: 'V', company: 'Visa', cik: 1403161 },
  { symbol: 'WMT', company: 'Walmart', cik: 104169 },
  { symbol: 'XOM', company: 'Exxon Mobil', cik: 2115436, before: 34088 },
  { symbol: 'CAT', company: 'Caterpillar', cik: 18230 },
]
type Issuer = (typeof issuers)[number]

export type FilingRevision = {
  id: string
  form: string
  title: string
  filedAt: string
  reportDate: string | null
  amended: boolean
  itemLabels: string[]
  url: string
  indexUrl: string
}

export type Filing = {
  id: string
  symbol: string
  company: string
  cik: number
  form: string
  title: string
  importance: 1 | 2 | 3
  filedAt: string
  reportDate: string | null
  amended: boolean
  itemLabels: string[]
  url: string
  indexUrl: string
  revisions: FilingRevision[]
}

export type EventReaction = {
  source: 'Alpha Vantage'
  beforeDate: string
  beforeClose: number
  afterDate: string
  afterClose: number
  changePct: number
}

const day = 86_400_000
const windowDays = 120
const refreshMs = 10 * 60_000
const retryMs = 30_000
const nyDateFmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' })
const isoDateRe = /^\d{4}-\d{2}-\d{2}$/

const reports: Record<string, [string, Filing['importance']]> = {
  '10-K': ['Annual report', 3],
  '10-Q': ['Quarterly report', 3],
  'DEF 14A': ['Proxy statement', 1],
}
// Form 8-K item numbers, most significant first.
const items: [string, string, Filing['importance']][] = [
  ['1.03', 'Bankruptcy or receivership', 3],
  ['4.02', 'Past financial statements no longer reliable', 3],
  ['1.05', 'Material cybersecurity incident', 3],
  ['2.02', 'Financial results', 3],
  ['2.01', 'Acquisition or sale completed', 3],
  ['3.01', 'Listing notice', 2],
  ['2.06', 'Material impairment', 2],
  ['2.05', 'Exit or restructuring costs', 2],
  ['1.01', 'Material agreement signed', 2],
  ['1.02', 'Material agreement ended', 2],
  ['5.02', 'Director or executive change', 2],
  ['4.01', 'Auditor change', 2],
  ['2.03', 'New financial obligation', 1],
  ['5.07', 'Shareholder vote results', 1],
  ['5.03', 'Bylaw or charter change', 1],
  ['7.01', 'Regulation FD disclosure', 1],
  ['8.01', 'Other company event', 1],
]
const extraItems: Record<string, string> = {
  '9.01': 'Financial statements and exhibits',
  '3.02': 'Unregistered equity sales',
  '3.03': 'Material modification to shareholder rights',
  '5.01': 'Changes in control of registrant',
  '5.04': 'Temporary trading suspension',
  '5.05': 'Code of ethics amendment',
}

const texts = z.array(z.string())
const submissions = z.object({
  filings: z.object({
    recent: z.object({
      accessionNumber: texts,
      acceptanceDateTime: texts,
      form: texts,
      items: texts,
      primaryDocument: texts,
      reportDate: texts.optional(),
    }),
  }),
})

function decodeItemLabels(form: string, codes: string): string[] {
  const base = form.replace(/\/A$/, '')
  if (base !== '8-K' || !codes.trim()) return []
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of codes.split(',')) {
    const code = raw.trim()
    if (!code || seen.has(code)) continue
    seen.add(code)
    const primary = items.find(([c]) => c === code)
    if (primary) {
      out.push(`Item ${code} · ${primary[1]}`)
    } else if (extraItems[code]) {
      out.push(`Item ${code} · ${extraItems[code]}`)
    }
  }
  return out
}

function describe(form: string, codes: string): [string, Filing['importance']] | null {
  const base = form.replace(/\/A$/, '')
  if (base !== '8-K') return reports[base] ?? null
  const listed = codes.split(',').map((s) => s.trim())
  const match = items.find(([code]) => listed.includes(code))
  return match ? [match[1], match[2]] : ['Current report', 1]
}

export function parseFilings(raw: unknown, issuer: Issuer, since: number): Filing[] {
  const { recent } = submissions.parse(raw).filings
  const parsed = recent.accessionNumber.flatMap((id, i) => {
    const form = recent.form[i] ?? ''
    const rawItems = recent.items[i] ?? ''
    const kind = describe(form, rawItems)
    const filed = Date.parse(recent.acceptanceDateTime[i] ?? '')
    if (!kind || !/^\d{10}-\d{2}-\d{6}$/.test(id) || !(filed >= since)) return []
    const document = recent.primaryDocument[i] ?? ''
    const file = /^[\w-][\w.-]*$/.test(document) ? document : `${id}-index.htm`
    const baseUrl = `https://www.sec.gov/Archives/edgar/data/${issuer.cik}/${id.replaceAll('-', '')}`
    const indexUrl = `${baseUrl}/${id}-index.htm`
    const url = `${baseUrl}/${file}`
    const rawReportDate = recent.reportDate?.[i] ?? ''
    const reportDate = isoDateRe.test(rawReportDate) ? rawReportDate : null
    const amended = form.endsWith('/A')
    const itemLabels = decodeItemLabels(form, rawItems)
    const filedAt = new Date(filed).toISOString()
    const title = amended ? `${kind[0]} (amended)` : kind[0]
    const revision: FilingRevision = {
      id,
      form,
      title,
      filedAt,
      reportDate,
      amended,
      itemLabels,
      url,
      indexUrl,
    }
    return [{ baseForm: form.replace(/\/A$/, ''), importance: kind[1], revision }]
  })

  // Collapse original filings and subsequent /A amendments for the same issuer,
  // form family and effective reportDate into one canonical event while preserving
  // every revision chronologically.
  const groups = new Map<string, typeof parsed>()
  for (const entry of parsed) {
    const { baseForm, revision } = entry
    const key =
      revision.reportDate && baseForm !== '8-K'
        ? `${issuer.symbol}:${baseForm}:${revision.reportDate}`
        : revision.reportDate &&
            baseForm === '8-K' &&
            parsed.some(
              (other) =>
                other !== entry &&
                other.baseForm === '8-K' &&
                other.revision.reportDate === revision.reportDate &&
                (other.revision.amended || revision.amended),
            )
          ? `${issuer.symbol}:8-K:${revision.reportDate}`
          : `${issuer.symbol}:${revision.id}`
    const list = groups.get(key)
    if (list) list.push(entry)
    else groups.set(key, [entry])
  }

  const events: Filing[] = []
  for (const entries of groups.values()) {
    const ordered = [...entries].sort(
      (a, b) =>
        a.revision.filedAt.localeCompare(b.revision.filedAt) ||
        a.revision.id.localeCompare(b.revision.id),
    )
    const original = ordered[0]
    const latest = ordered[ordered.length - 1]
    const maxImportance = Math.max(...ordered.map((e) => e.importance)) as 1 | 2 | 3
    const mergedLabels = Array.from(new Set(ordered.flatMap((e) => e.revision.itemLabels)))
    events.push({
      // Anchor canonical event ID on the earliest filing's accession number so
      // amendments update the event without breaking links or history.
      id: original.revision.id,
      symbol: issuer.symbol,
      company: issuer.company,
      cik: issuer.cik,
      form: latest.revision.form,
      title: latest.revision.title,
      importance: maxImportance,
      filedAt: latest.revision.filedAt,
      reportDate: latest.revision.reportDate ?? original.revision.reportDate,
      amended: ordered.some((e) => e.revision.amended),
      itemLabels: mergedLabels,
      url: latest.revision.url,
      indexUrl: latest.revision.indexUrl,
      revisions: ordered.map((e) => e.revision),
    })
  }
  return events
}

/**
 * Computes deterministic closing-price reaction across the filing's New York
 * trading date using already-observed daily bars. Never fabricates a return.
 */
export function eventReaction(
  filedAt: string,
  history: { date: string; close: number }[],
): EventReaction | null {
  const filedMs = Date.parse(filedAt)
  if (!Number.isFinite(filedMs) || history.length < 2) return null
  const eventDay = nyDateFmt.format(filedMs)
  const sorted = [...history].sort((a, b) => a.date.localeCompare(b.date))
  let before: { date: string; close: number } | undefined
  let after: { date: string; close: number } | undefined
  for (const bar of sorted) {
    if (bar.date < eventDay) before = bar
    else if (!after && bar.date >= eventDay) after = bar
  }
  if (!before || !after || !(before.close > 0) || !(after.close > 0)) return null
  const gapDays = (Date.parse(after.date) - Date.parse(eventDay)) / day
  if (gapDays > 5) return null
  const changePct = ((after.close - before.close) / before.close) * 100
  return {
    source: 'Alpha Vantage',
    beforeDate: before.date,
    beforeClose: before.close,
    afterDate: after.date,
    afterClose: after.close,
    changePct,
  }
}

export function createFeed({
  contact,
  fetcher = fetch,
  now = Date.now,
  gapMs = 150,
}: {
  contact: string
  fetcher?: typeof fetch
  now?: () => number
  gapMs?: number
}) {
  const saved = new Map<string, Filing[]>()
  let unavailable: string[] = []
  let checkedAt: number | null = null
  let attemptedAt = Number.NEGATIVE_INFINITY
  let pending: Promise<void> | undefined

  async function refresh() {
    attemptedAt = now()
    const failed: string[] = []
    for (const issuer of issuers) {
      try {
        const cik = String(issuer.cik).padStart(10, '0')
        const response = await fetcher(`https://data.sec.gov/submissions/CIK${cik}.json`, {
          headers: { 'user-agent': `Ticker development ${contact}` },
          redirect: 'error',
          signal: AbortSignal.timeout(10_000),
        })
        if (!response.ok) throw new Error(`SEC responded ${response.status}`)
        const since = now() - windowDays * day
        saved.set(issuer.symbol, parseFilings(await response.json(), issuer, since))
      } catch {
        failed.push(issuer.symbol)
      }
      // The SEC allows 10 requests per second across all of a client's machines.
      await sleep(gapMs)
    }
    unavailable = failed
    if (failed.length < issuers.length) checkedAt = now()
  }

  async function snapshot() {
    const wait = checkedAt === null ? retryMs : refreshMs
    if (!pending && now() - attemptedAt >= wait)
      pending = refresh().finally(() => {
        pending = undefined
      })
    if (checkedAt === null) await pending
    if (checkedAt === null) throw new Error('No SEC filings loaded')
    const unique = new Map([...saved.values()].flat().map((filing) => [filing.id, filing]))
    return {
      source: 'SEC EDGAR' as const,
      checkedAt: new Date(checkedAt).toISOString(),
      windowDays,
      unavailable,
      items: [...unique.values()].sort(
        (a, b) => b.filedAt.localeCompare(a.filedAt) || a.id.localeCompare(b.id),
      ),
    }
  }

  async function bySymbol(symbol: string) {
    const data = await snapshot()
    return {
      source: data.source,
      checkedAt: data.checkedAt,
      symbol,
      unavailable: data.unavailable.includes(symbol),
      items: data.items.filter((f) => f.symbol === symbol),
    }
  }

  async function byId(id: string) {
    const data = await snapshot()
    const event = data.items.find((f) => f.id === id || f.revisions.some((r) => r.id === id))
    if (!event) return null
    const related = data.items
      .filter((f) => f.symbol === event.symbol && f.id !== event.id)
      .slice(0, 6)
    return {
      source: data.source,
      checkedAt: data.checkedAt,
      event,
      related,
    }
  }

  return Object.assign(snapshot, { bySymbol, byId })
}
export type FeedSource = ReturnType<typeof createFeed>
