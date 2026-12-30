import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { z } from 'zod'

const price = z.number().positive()
/** One stock's daily prices. */
export const dailyEntry = z.object({
  /** When these prices were downloaded. */
  at: z.number().int().positive(),
  bars: z
    .array(
      z.object({
        date: z.iso.date(),
        close: price,
        open: price.optional(),
        high: price.optional(),
        low: price.optional(),
      }),
    )
    .min(1)
    .max(100),
})

/** Git-ignored, like every provider payload. */
const saved = (name: string) =>
  fileURLToPath(new URL(`../../../private-data/markets/${name}.json`, import.meta.url))
export const dailyFile = saved('daily')
export const datesFile = saved('dates')

/**
 * The last download of each item on disk. The free plans allow few downloads a day, and without
 * this every restart would spend them again. A damaged file counts as empty. Without a file it
 * only remembers until the next restart.
 */
export function createShelf<Entry>(file: string | null, entry: z.ZodType<Entry>) {
  let entries: Map<string, Entry> | undefined
  function open() {
    if (entries) return entries
    entries = new Map()
    if (!file) return entries
    try {
      const content = z
        .record(z.string(), z.unknown())
        .parse(JSON.parse(readFileSync(file, 'utf8')))
      for (const [symbol, value] of Object.entries(content)) {
        const parsed = entry.safeParse(value)
        if (parsed.success) entries.set(symbol, parsed.data)
      }
    } catch {
      // Missing or unreadable. The next download writes a new file.
    }
    return entries
  }
  return {
    get: (symbol: string) => open().get(symbol),
    set(symbol: string, value: Entry) {
      open().set(symbol, value)
      if (!file) return
      try {
        mkdirSync(dirname(file), { recursive: true })
        writeFileSync(`${file}.tmp`, JSON.stringify(Object.fromEntries(open())))
        renameSync(`${file}.tmp`, file)
      } catch {
        // It stays in memory. Only the next restart has to download it again.
      }
    },
  }
}
export type Shelf<Entry> = ReturnType<typeof createShelf<Entry>>
export type DailyShelf = Shelf<z.infer<typeof dailyEntry>>
