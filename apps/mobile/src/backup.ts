import {
  type AlertRule,
  type AlertStore,
  decodeAlertStore,
  maxAlertDeliveries,
  maxAlertRules,
} from './alerts'
import { bookStore } from './book'
import { decodeSaved, type Entry, savedLimit } from './briefing'
import { localDay } from './calendar'
import { decodeFlex, emptyFlex, type FlexStore, keyOf, testLimit } from './flex'
import { decodeHistory, encodeHistory, type History, longerHistory, noHistory } from './history'
import { decodeBook, type Holdings, type Paid } from './holdings'
import { recordKey, sessionStore, type Vault } from './sessionStore'
import { decodeTheses, maxTheses, type Thesis } from './theses'

/** Everything that exists only on this device, apart from display choices and usage counts. */
export type Kept = {
  holdings: { holdings: Holdings; paid: Paid }
  history: History
  theses: Thesis[]
  alerts: AlertStore
  reading: Entry[]
  flex: FlexStore
}
export type Part = keyof Kept
export const partNames: Record<Part, string> = {
  holdings: 'Holdings',
  history: 'Days of history',
  theses: 'Theses',
  alerts: 'Alerts',
  reading: 'Saved stories',
  flex: 'Strategy tests',
}
export const parts = Object.keys(partNames) as Part[]
const nothing = (): Kept => ({
  holdings: { holdings: {}, paid: {} },
  history: noHistory,
  theses: [],
  alerts: { rules: [], deliveries: [] },
  reading: [],
  flex: emptyFlex,
})

export const countOf = (kept: Kept): Record<Part, number> => ({
  holdings: Object.keys(kept.holdings.holdings).length,
  history: kept.history.points.length,
  theses: kept.theses.length,
  alerts: kept.alerts.rules.length,
  reading: kept.reading.length,
  flex: kept.flex.tests.length,
})
/** Past alerts and the number of ideas tried matter even when their lists are empty. */
const holdsAny = (kept: Kept, part: Part) =>
  countOf(kept)[part] > 0 ||
  (part === 'alerts' && kept.alerts.deliveries.length > 0) ||
  (part === 'flex' && kept.flex.ideas > 0)
export const isEmpty = (kept: Kept) => !parts.some((part) => holdsAny(kept, part))

/**
 * Reads what this device keeps. A record that is there but makes no sense is named in `damaged`.
 * When the phone can't be read at all, this throws, so that nothing is mistaken for empty.
 */
export async function readKept(vault: Vault, userId: string, now: number) {
  const store = sessionStore(vault)
  const book = await bookStore(vault, userId).read()
  const text = async (part: Part) => store.getItem(recordKey(part, userId))
  const [history, theses, alerts, reading, flex] = [
    await text('history'),
    await text('theses'),
    await text('alerts'),
    await text('reading'),
    await text('flex'),
  ]
  const kept = nothing()
  const damaged: Part[] = []
  const take = <P extends Part>(part: P, read: () => Kept[P]) => {
    try {
      kept[part] = read()
    } catch {
      damaged.push(part)
    }
  }
  take('holdings', book)
  take('history', () => decodeHistory(history))
  take('theses', () => decodeTheses(theses))
  take('alerts', () => decodeAlertStore(alerts))
  take('reading', () => decodeSaved(reading, now))
  take('flex', () => decodeFlex(flex))
  return { kept, damaged }
}

/** The second version added the history. */
const version = 2
/** More than the fullest phone could hold. */
export const maxBackupBytes = 5_000_000
export const backupName = (now: number) => `Ticker backup ${localDay(now)}.json`

/** The file says nothing about the account, so it works after signing up with another address. */
export function encodeBackup({ holdings, history, ...rest }: Kept, now: number) {
  const book = { units: holdings.holdings, paid: holdings.paid }
  return JSON.stringify(
    {
      app: 'ticker',
      version,
      savedAt: new Date(now).toISOString(),
      ...rest,
      history: JSON.parse(encodeHistory(history)),
      holdings: book,
    },
    null,
    1,
  )
}

/** A reason that can be shown as it is. */
export class BackupError extends Error {}

/** Checks every record as strictly as the app does on its own, and refuses the whole file otherwise. */
export function decodeBackup(text: string, now: number): { savedAt: string; kept: Kept } {
  let file: Record<string, unknown> | null = null
  try {
    file = JSON.parse(text)
  } catch {}
  if (!file || typeof file !== 'object' || file.app !== 'ticker')
    throw new BackupError(
      'This isn’t a Ticker backup, or part of it is missing. Nothing was changed.',
    )
  if (typeof file.version === 'number' && file.version > version)
    throw new BackupError('This backup comes from a newer Ticker. Update the app, then try again.')
  try {
    const part = (name: Part) => JSON.stringify(file[name] ?? null)
    const older = file.version === 1
    if ((file.version !== version && !older) || Number.isNaN(Date.parse(String(file.savedAt))))
      throw new Error()
    const alerts = decodeAlertStore(part('alerts'))
    const flex = decodeFlex(part('flex'))
    // These two skip what they can't read, which is right on the phone but would hide a loss here.
    const given = file as { alerts: AlertStore; flex: FlexStore }
    if (
      alerts.rules.length !== given.alerts.rules.length ||
      alerts.deliveries.length !== given.alerts.deliveries.length ||
      flex.tests.length !== given.flex.tests.length ||
      flex.seen.length !== given.flex.seen.length ||
      flex.ideas !== given.flex.ideas
    )
      throw new Error()
    const kept = {
      holdings: decodeBook(part('holdings')),
      history: older ? noHistory : decodeHistory(part('history')),
      theses: decodeTheses(part('theses')),
      alerts,
      reading: decodeSaved(part('reading'), now),
      flex,
    }
    return { savedAt: String(file.savedAt), kept }
  } catch {
    throw new BackupError('This backup is damaged, so it can’t be loaded. Nothing was changed.')
  }
}

/** What is on the phone first, then what only the file has, up to the limit. */
function join<T>(mine: T[], theirs: T[], id: (x: T) => string, limit: number) {
  const known = new Set(mine.map(id))
  const all = [...mine, ...theirs.filter((x) => !known.has(id(x)))]
  return { items: all.slice(0, limit), left: Math.max(0, all.length - limit) }
}
const sameRule = (r: AlertRule) =>
  [r.assetKind, r.assetId, r.kind, r.threshold, r.highImpactOnly].join()
/** A thesis only ever grows, so the copy with its outcome or more versions is the later one. */
const progress = (t: Thesis) => (t.resolution ? 1000 : 0) + t.versions.length

/**
 * Adds a file to what the phone has. Only holdings are replaced, because adding up two lists would
 * bring back what was sold, and the longer history stays. Nothing else can be lost, so an older file can't hide a wrong thesis or
 * lower the number of ideas tried.
 */
export function combine(mine: Kept, file: Kept) {
  const theirs = new Map(file.theses.map((t) => [t.id, t]))
  const theses = join(
    mine.theses.map((t) => {
      const other = theirs.get(t.id)
      return other && progress(other) > progress(t) ? other : t
    }),
    file.theses,
    (t) => t.id,
    maxTheses,
  )
  const ids = new Set(mine.alerts.rules.map((r) => r.id))
  const rules = join(
    mine.alerts.rules,
    file.alerts.rules.filter((r) => !ids.has(r.id)),
    sameRule,
    maxAlertRules,
  )
  const deliveries = join(
    mine.alerts.deliveries,
    file.alerts.deliveries,
    (d) => d.deliveryKey,
    Number.POSITIVE_INFINITY,
  )
  const reading = join(mine.reading, file.reading, (x) => x.id, savedLimit)
  const tests = join(mine.flex.tests, file.flex.tests, (t) => keyOf(t.idea), testLimit)
  const seen = [...new Set([...mine.flex.seen, ...file.flex.seen])]
  const newest = <T>(items: T[], at: (x: T) => number) => [...items].sort((a, b) => at(b) - at(a))
  const kept: Kept = {
    holdings: holdsAny(file, 'holdings') ? file.holdings : mine.holdings,
    history: longerHistory(mine.history, file.history),
    theses: newest(theses.items, (t) => Date.parse(t.createdAt)),
    alerts: {
      rules: newest(rules.items, (r) => Date.parse(r.createdAt)),
      // The app itself drops the oldest of these.
      deliveries: newest(deliveries.items, (d) => Date.parse(d.triggeredAt)).slice(
        0,
        maxAlertDeliveries,
      ),
    },
    reading: reading.items,
    flex: {
      ideas: Math.max(mine.flex.ideas, file.flex.ideas, seen.length),
      seen: seen.slice(0, 300),
      tests: newest(tests.items, (t) => t.at),
    },
  }
  const left = {
    theses: theses.left,
    alerts: rules.left,
    reading: reading.left,
    flex: tests.left,
  }
  return { kept, left }
}

/**
 * Loads a file. Holdings are written last and everything before them only adds, so after an
 * interruption the same file can be loaded again with the same result.
 */
export async function loadKept(vault: Vault, userId: string, file: Kept, now: number) {
  const store = sessionStore(vault)
  const { kept, left } = combine((await readKept(vault, userId, now)).kept, file)
  if (holdsAny(file, 'history'))
    await store.setItem(recordKey('history', userId), encodeHistory(kept.history))
  for (const part of ['theses', 'alerts', 'reading', 'flex'] as const)
    if (holdsAny(file, part))
      await store.setItem(recordKey(part, userId), JSON.stringify(kept[part]))
  if (holdsAny(file, 'holdings'))
    await bookStore(vault, userId).write(kept.holdings.holdings, kept.holdings.paid)
  return { kept, left }
}
