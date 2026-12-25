import 'react-native-url-polyfill/auto'
import './nativeCrypto'
import { createClient } from '@supabase/supabase-js'
import Constants, { ExecutionEnvironment } from 'expo-constants'
import { createURL } from 'expo-linking'
import * as SecureStore from 'expo-secure-store'
import * as WebBrowser from 'expo-web-browser'
import { sessionStore } from './sessionStore'

const url = process.env.EXPO_PUBLIC_SUPABASE_URL
const key = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY
export const emailRedirectTo =
  Constants.executionEnvironment === ExecutionEnvironment.StoreClient
    ? createURL('auth/email')
    : 'ticker://auth/email'
export const configured = !!(
  url &&
  /^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(url) &&
  key?.startsWith('sb_publishable_')
)

function create() {
  if (!configured || !url || !key) return null
  return createClient(url, key, {
    auth: {
      storage: sessionStore(SecureStore),
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
      flowType: 'pkce',
    },
  })
}
const instance = create()
export function client() {
  if (!instance) throw new Error('Missing Supabase public configuration')
  return instance
}

export type Provider = 'google' | 'apple'
export async function availableProviders(signal: AbortSignal) {
  if (!key || Constants.executionEnvironment === ExecutionEnvironment.StoreClient) return []
  const result = await fetch(`${url}/auth/v1/settings`, {
    headers: { apikey: key },
    signal,
    redirect: 'error',
  })
  if (!result.ok) return []
  const data = await result.json()
  return (['apple', 'google'] as const).filter((provider) => data.external?.[provider] === true)
}
export async function socialSignIn(provider: Provider) {
  const redirectTo = 'ticker://auth/callback'
  const { data, error } = await client().auth.signInWithOAuth({
    provider,
    options: { redirectTo, skipBrowserRedirect: true },
  })
  if (error) throw error
  const response = await WebBrowser.openAuthSessionAsync(data.url, redirectTo)
  if (response.type !== 'success') return
  const callback = new URL(response.url)
  const code = callback.searchParams.get('code')
  if (
    !code ||
    callback.protocol !== 'ticker:' ||
    callback.host !== 'auth' ||
    callback.pathname !== '/callback'
  )
    throw new Error('Invalid sign-in response')
  const exchange = await client().auth.exchangeCodeForSession(code)
  if (exchange.error) throw exchange.error
}
export async function logOut() {
  const result = await client().auth.signOut({ scope: 'local' })
  if (result.error) throw result.error
}
