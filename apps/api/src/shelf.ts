import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { z } from 'zod'

const price = z.number().positive()
const entry = z.object({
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
type Entry = z.infer<typeof entry>

/** Git-ignored, like every provider payload. */
export const dailyFile = fileURLToPath(
  new URL('../../../private-data/markets/daily.json', import.meta.url),
)

/**
 * The last daily prices of each stock on disk. The free plan allows 25 downloads a day, and
 * without this every restart would spend them again. A damaged file counts as empty.
 */
export function createShelf(file: string) {
  let entries: Map<string, Entry> | undefined
  function open() {
    if (entries) return entries
    entries = new Map()
    try {
      const saved = z.record(z.string(), z.unknown()).parse(JSON.parse(readFileSync(file, 'utf8')))
      for (const [symbol, value] of Object.entries(saved)) {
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
      try {
        mkdirSync(dirname(file), { recursive: true })
        writeFileSync(`${file}.tmp`, JSON.stringify(Object.fromEntries(open())))
        renameSync(`${file}.tmp`, file)
      } catch {
        // Prices stay in memory. Only the next restart has to download them again.
      }
    },
  }
}
export type Shelf = ReturnType<typeof createShelf>
