import type { Followed } from './agents'
import { formatShortDate } from './chart'
import { kindOf, labelOf } from './holdings'
import { directionLabels, horizonDays, type Thesis } from './theses'

export type CompanyDate = { symbol: string; from: string; to: string; sources: string[] }
export type Release = {
  kind: string
  title: string
  why: string
  date: string
  time: string
  source: string
  url: string
}
export type Calendar = { companies: CompanyDate[]; releases: Release[]; warming: boolean }

const isDay = (x: unknown): x is string =>
  typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x) && Number.isFinite(Date.parse(x))
const isText = (x: unknown): x is string => typeof x === 'string' && x.length > 0 && x.length < 200

export function parseCalendar(input: unknown): Calendar {
  const { companies, releases, warming } = input as Record<string, unknown>
  if (!Array.isArray(companies) || !Array.isArray(releases)) throw new Error('Bad calendar')
  return {
    companies: companies.filter((x): x is CompanyDate => {
      const kind = kindOf(x?.symbol)
      return (
        (kind === 'USD' || kind === 'CAD') &&
        isDay(x.from) &&
        isDay(x.to) &&
        x.from <= x.to &&
        Array.isArray(x.sources) &&
        x.sources.length > 0 &&
        x.sources.every(isText)
      )
    }),
    releases: releases.filter(
      (x): x is Release =>
        isDay(x?.date) &&
        [x.kind, x.title, x.why, x.time, x.source, x.url].every(isText) &&
        x.url.startsWith('https://'),
    ),
    warming: warming === true,
  }
}

/** The reader's own date, because "today" should match the phone. */
export function localDay(now: number) {
  const d = new Date(now)
  const two = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`
}

/** "Jan 27", "Jan 26–27" or "Jan 27 – Feb 4". */
export function rangeText(from: string, to: string) {
  if (from === to) return formatShortDate(from)
  return from.slice(0, 7) === to.slice(0, 7)
    ? `${formatShortDate(from)}–${Number(to.slice(8))}`
    : `${formatShortDate(from)} – ${formatShortDate(to)}`
}

/** How far away it is. Inside a range it can come on any day. */
export function awayText(from: string, to: string, today: string) {
  const days = Math.round((Date.parse(from) - Date.parse(today)) / 86400000)
  if (days < 0 || (days === 0 && from !== to)) return 'Any day'
  return days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : `In ${days} days`
}

/** What an own date opens. */
export type Target =
  | { kind: 'thesis'; asset: Thesis['assetKind']; id: string }
  | { kind: 'run'; id: string }
  | { kind: 'paper' }

export type View = 'mine' | 'companies' | 'economy'
export type Item = {
  key: string
  /** The day it is sorted under, never in the past. */
  date: string
  from: string
  to: string
  title: string
  note: string
} & (
  | { symbol: string }
  /** `due` means that the day has come and the outcome is still to be recorded. */
  | { target: Target; due: boolean }
  /** `why` explains each kind of event once, the first time it comes up. */
  | { url: string; source: string; why?: string }
)

/**
 * The days on which the reader's own theses and Quant Lab runs end. A thesis stays until its outcome
 * is recorded, because a forgotten one is usually a wrong one. Hidden theses are left out, since
 * their pages don't show them.
 */
export function ownDates(
  theses: Thesis[],
  runs: Pick<Followed, 'id' | 'name' | 'to' | 'status'>[],
  /** When the paper bot's run ends, in seconds. */
  paperEnds: number | null,
  now: number,
): Item[] {
  const today = localDay(now)
  const waiting = theses
    .filter((t) => !t.resolution && !t.hidden)
    .map((t) => {
      const ends = Date.parse(t.resolveAt)
      const day = localDay(ends)
      const due = ends <= now
      const days = horizonDays[t.horizon]
      const name = t.assetKind === 'FX' ? t.symbol : labelOf(t.assetId).name
      return {
        key: `thesis-${t.id}`,
        date: due ? today : day,
        from: day,
        to: day,
        title: `Your ${name} thesis ${due ? 'is due' : 'ends'}`,
        note: due
          ? `Was due ${formatShortDate(day)}. Open it to record how it turned out.`
          : `${directionLabels[t.direction]} over ${days === 365 ? '1 year' : `${days} days`}`,
        target: { kind: 'thesis' as const, asset: t.assetKind, id: t.assetId },
        due,
      }
    })
  const run = (key: string, seconds: number, title: string, note: string, target: Target) => {
    const day = localDay(seconds * 1000)
    return { key, date: day, from: day, to: day, title, note, target, due: false }
  }
  const ending = runs
    .filter((x) => x.status === 'waiting' || x.status === 'running')
    .map((x) =>
      run(`run-${x.id}`, x.to, `${x.name} ends`, 'Strategy on live prices', {
        kind: 'run',
        id: x.id,
      }),
    )
  if (paperEnds !== null)
    ending.push(run('paper', paperEnds, 'Paper bot run ends', 'Quant Lab', { kind: 'paper' }))
  return [...waiting, ...ending.filter((x) => x.date >= today)]
}

/**
 * What is still to come, soonest first. `mine` holds the reader's own stocks with the economic
 * dates, which concern everyone. `own` holds their theses and runs.
 */
export function agenda(
  calendar: Calendar,
  view: View,
  mine: string[],
  today: string,
  own: Item[] = [],
): Item[] {
  const held = new Set(mine)
  const results = calendar.companies
    .filter(
      (x) => x.to >= today && (view === 'companies' || (view === 'mine' && held.has(x.symbol))),
    )
    .map(({ symbol, from, to, sources }) => {
      const ticker = labelOf(symbol).symbol
      return {
        key: symbol,
        date: from < today ? today : from,
        from,
        to,
        title: `${labelOf(symbol).name} results`,
        note: `${ticker} · ${
          from !== to ? rangeText(from, to) : `Estimate${sources.length < 2 ? ', one source' : ''}`
        }`,
        symbol,
      }
    })
  const explained = new Set<string>()
  const official = calendar.releases
    .filter((x) => view !== 'companies' && x.date >= today)
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((x) => {
      const why = explained.has(x.kind) ? undefined : x.why
      explained.add(x.kind)
      return {
        key: `${x.kind}-${x.date}`,
        date: x.date,
        from: x.date,
        to: x.date,
        title: x.title,
        note: `${x.time} Eastern`,
        url: x.url,
        source: x.source,
        why,
      }
    })
  return [...(view === 'mine' ? own : []), ...results, ...official].sort(
    (a, b) =>
      a.date.localeCompare(b.date) || a.to.localeCompare(b.to) || a.key.localeCompare(b.key),
  )
}

const monthName = new Intl.DateTimeFormat('en-US', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
})
/** Consecutive items under their month. */
export function byMonth(items: Item[]) {
  const months: { name: string; items: Item[] }[] = []
  for (const item of items) {
    const name = monthName.format(Date.parse(item.date))
    if (months.at(-1)?.name !== name) months.push({ name, items: [] })
    months.at(-1)?.items.push(item)
  }
  return months
}
