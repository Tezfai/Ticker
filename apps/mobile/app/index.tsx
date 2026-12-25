import type { User } from '@supabase/supabase-js'
import { useLinkingURL } from 'expo-linking'
import * as SecureStore from 'expo-secure-store'
import { StatusBar } from 'expo-status-bar'
import { useEffect, useRef, useState } from 'react'
import { ActivityIndicator, AppState, View } from 'react-native'
import { Access, Recovery } from '../src/access'
import { client, configured, emailRedirectTo } from '../src/client'
import { emailCallback } from '../src/model'
import { Account } from '../src/profile-ui'
import { Button, day, Heading, night, Screen, Theme, useColors } from '../src/ui'

function Gate() {
  const c = useColors()
  const [user, setUser] = useState<User | null>()
  const [recovery, setRecovery] = useState(false)
  const [fault, setFault] = useState(false)
  const [attempt, retry] = useState(0)
  const url = useLinkingURL()
  const handled = useRef<string | null>(null)
  const [link, setLink] = useState<'idle' | 'opening' | 'invalid'>('idle')
  // biome-ignore lint/correctness/useExhaustiveDependencies: allow session restore to be retried
  useEffect(() => {
    if (!configured) return
    const auth = client().auth
    let active = true
    const { data } = auth.onAuthStateChange((event, session) => {
      if (!active) return
      if (event === 'PASSWORD_RECOVERY') setRecovery(true)
      if (!session) setRecovery(false)
      setUser(session?.user ?? null)
    })
    auth
      .getSession()
      .then(({ error }) => {
        if (active && error) setFault(true)
      })
      .catch(() => {
        if (active) setFault(true)
      })
    const update = (state: string) => {
      if (state === 'active') void auth.startAutoRefresh()
      else void auth.stopAutoRefresh()
    }
    update(AppState.currentState ?? 'active')
    const listener = AppState.addEventListener('change', update)
    return () => {
      active = false
      data.subscription.unsubscribe()
      listener.remove()
      void auth.stopAutoRefresh()
    }
  }, [attempt])
  useEffect(() => {
    if (!url || handled.current === url || user === undefined || !configured) return
    handled.current = url
    const callback = emailCallback(url, emailRedirectTo)
    // Never let a new URL replace an active account.
    if (user || !callback) return
    if (!callback.code) {
      setLink('invalid')
      return
    }
    setLink('opening')
    client()
      .auth.exchangeCodeForSession(callback.code)
      .then(({ error }) => setLink(error ? 'invalid' : 'idle'))
      .catch(() => setLink('invalid'))
  }, [url, user])
  if (!configured)
    return (
      <Screen center>
        <Heading
          title="Setup required"
          note="Add the public Supabase URL and publishable key to the mobile environment, then restart Expo."
        />
      </Screen>
    )
  if (fault)
    return (
      <Screen center>
        <Heading title="Session unavailable" note="Unlock your device and check your connection." />
        <Button
          label="Try again"
          onPress={() => {
            setFault(false)
            retry((n) => n + 1)
          }}
        />
      </Screen>
    )
  if (user === undefined || link === 'opening')
    return (
      <View style={{ flex: 1, backgroundColor: c.bg, justifyContent: 'center' }}>
        <ActivityIndicator color={c.accent} />
      </View>
    )
  if (!user && link === 'invalid')
    return (
      <Screen center>
        <Heading
          title="Link unavailable"
          note="Open the latest email on the phone where you requested it. If the link has expired, request a new one."
        />
        <Button label="Back to Ticker" onPress={() => setLink('idle')} />
      </Screen>
    )
  if (!user) return <Access />
  if (recovery) return <Recovery done={() => setRecovery(false)} />
  return <Account key={user.id} user={user} />
}

export default function Index() {
  const [light, setLight] = useState(false)
  useEffect(() => {
    SecureStore.getItemAsync('ticker-theme')
      .then((t) => setLight(t === 'day'))
      .catch(() => {})
  }, [])
  function toggle() {
    setLight(!light)
    void SecureStore.setItemAsync('ticker-theme', light ? 'night' : 'day').catch(() => {})
  }
  return (
    <Theme.Provider value={{ colors: light ? day : night, toggle }}>
      <StatusBar style={light ? 'dark' : 'light'} />
      <Gate />
    </Theme.Provider>
  )
}
