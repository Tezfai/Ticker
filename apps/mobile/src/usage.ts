import * as SecureStore from 'expo-secure-store'
import { bumpUsageCounter, decodeUsageCounters, type UsageKey } from './metrics'
import { recordKey, sessionStore } from './sessionStore'

const store = sessionStore(SecureStore)
let activeUsageUserId: string | null = null
let writeQueue: Promise<unknown> = Promise.resolve()

export function setActiveUsageUser(userId: string | null) {
  activeUsageUserId = userId
}

export function trackUsage(key: UsageKey) {
  const uid = activeUsageUserId
  if (!uid) return
  const storageKey = recordKey('usage', uid)
  writeQueue = writeQueue
    .then(async () => {
      const current = decodeUsageCounters(await store.getItem(storageKey))
      const next = bumpUsageCounter(current, key)
      await store.setItem(storageKey, JSON.stringify(next))
    })
    .catch(() => {})
}
