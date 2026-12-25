import { CryptoDigestAlgorithm, digest, getRandomValues, randomUUID } from 'expo-crypto'

// Supabase Auth uses these Web Crypto methods for PKCE. Supply the native
// equivalents where Hermes lacks them, preserving existing runtime methods.
const provider = globalThis.crypto ?? {}
if (!globalThis.crypto) Object.defineProperty(globalThis, 'crypto', { value: provider })
if (!provider.getRandomValues) Object.assign(provider, { getRandomValues })
if (!provider.randomUUID) Object.assign(provider, { randomUUID })
if (!provider.subtle) Object.assign(provider, { subtle: {} })
if (!provider.subtle.digest) {
  Object.assign(provider.subtle, {
    digest(algorithm: string | { name: string }, input: Parameters<typeof digest>[1]) {
      const name = typeof algorithm === 'string' ? algorithm : algorithm.name
      if (name.toUpperCase() !== 'SHA-256') throw new Error('Unsupported digest')
      return digest(CryptoDigestAlgorithm.SHA256, input)
    },
  })
}
