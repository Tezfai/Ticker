// The native keychain may reject values over 2 KB. Write the inactive
// slot first, then swap the pointer so an interrupted write remains readable.
export type Vault = {
  getItemAsync: (key: string) => Promise<string | null>
  setItemAsync: (key: string, value: string) => Promise<void>
  deleteItemAsync: (key: string) => Promise<void>
}
/** Where a feature keeps its record for one account. Backups read the same places. */
export const recordKey = (
  name: 'alerts' | 'flex' | 'history' | 'holdings' | 'reading' | 'theses' | 'usage',
  userId: string,
) => `ticker.${name}.${userId}`

export function sessionStore(vault: Vault) {
  const size = 1800
  async function clear(slot: string) {
    const count = Number(await vault.getItemAsync(slot))
    for (let i = 0; i < count; i++) await vault.deleteItemAsync(`${slot}.${i}`)
    await vault.deleteItemAsync(slot)
  }
  return {
    async getItem(key: string) {
      const slot = await vault.getItemAsync(key)
      if (!slot) return null
      const count = Number(await vault.getItemAsync(slot))
      if (!count) return null
      let value = ''
      for (let i = 0; i < count; i++) {
        const part = await vault.getItemAsync(`${slot}.${i}`)
        if (part === null) return null
        value += part
      }
      return decodeURIComponent(value)
    },
    async setItem(key: string, value: string) {
      const previous = await vault.getItemAsync(key)
      const slot = previous === `${key}.a` ? `${key}.b` : `${key}.a`
      const encoded = encodeURIComponent(value)
      await clear(slot)
      await vault.setItemAsync(slot, String(Math.ceil(encoded.length / size)))
      for (let i = 0; i < encoded.length; i += size)
        await vault.setItemAsync(`${slot}.${i / size}`, encoded.slice(i, i + size))
      await vault.setItemAsync(key, slot)
      if (previous) await clear(previous)
    },
    async removeItem(key: string) {
      await vault.deleteItemAsync(key)
      await clear(`${key}.a`)
      await clear(`${key}.b`)
    },
  }
}

/** Shown as it is. `damaged` means that trying again won't help. */
export class RecordError extends Error {
  constructor(
    what: string,
    readonly damaged: boolean,
  ) {
    super(
      damaged
        ? `Your saved ${what} are damaged and can’t be read. New ones can’t be saved until you load a backup or delete the damaged ones.`
        : `Ticker can’t read your saved ${what} right now, so it won’t save anything over them. Try again in a moment.`,
    )
  }
}
/** Reads a list, and never lets one that couldn't be read pass for an empty one. */
export async function readRecord<T>(
  store: { getItem: (key: string) => Promise<string | null> },
  key: string,
  what: string,
  decode: (raw: string | null) => T,
): Promise<T> {
  let raw: string | null
  try {
    raw = await store.getItem(key)
  } catch {
    throw new RecordError(what, false)
  }
  try {
    return decode(raw)
  } catch {
    throw new RecordError(what, true)
  }
}
