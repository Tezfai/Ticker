import { decodeBook, decodeHoldings, encodeBook, type Holdings, type Paid } from './holdings'
import { recordKey, sessionStore, type Vault } from './sessionStore'

/** Holdings and what was paid for them, as one record on this device. */
export function bookStore(vault: Vault, userId: string) {
  const key = recordKey('holdings', userId)
  const store = sessionStore(vault)
  return {
    /** Reads the older record of quantities alone until the first save in the new form. */
    async read() {
      const value = await store.getItem(`${key}.book`)
      if (value !== null) return () => decodeBook(value)
      const older = await vault.getItemAsync(key)
      return () => ({ holdings: decodeHoldings(older), paid: {} as Paid })
    },
    async write(holdings: Holdings, paid: Paid) {
      await store.setItem(`${key}.book`, encodeBook(holdings, paid))
      // The older record would keep holdings that are removed later.
      await vault.deleteItemAsync(key).catch(() => undefined)
    },
  }
}
