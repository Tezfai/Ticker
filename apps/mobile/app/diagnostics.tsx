import { Redirect } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { useEffect, useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { apiOrigin } from '../src/api'
import { night } from '../src/colors'

export default function Diagnostics() {
  return __DEV__ ? <ConnectionCheck /> : <Redirect href="/" />
}
function ConnectionCheck() {
  const [attempt, retry] = useState(0)
  const [status, setStatus] = useState('Checking…')
  // biome-ignore lint/correctness/useExhaustiveDependencies: Retry intentionally reruns the same request.
  useEffect(() => {
    const origin = apiOrigin()
    if (!origin) {
      setStatus('Unconfigured')
      return
    }
    const controller = new AbortController()
    let active = true
    const timer = setTimeout(() => controller.abort(), 5000)
    setStatus('Checking…')
    fetch(`${origin}/health`, { signal: controller.signal })
      .then(async (r) => {
        const data = await r.json()
        if (active)
          setStatus(
            r.ok && data.service === 'ticker-api' && data.status === 'ok'
              ? 'Connected'
              : 'Unexpected response',
          )
      })
      .catch(() => {
        if (active) setStatus('Unreachable')
      })
      .finally(() => clearTimeout(timer))
    return () => {
      active = false
      clearTimeout(timer)
      controller.abort()
    }
  }, [attempt])
  return (
    <SafeAreaView style={s.screen}>
      <StatusBar style="light" />
      <Text style={s.label}>DEVELOPMENT</Text>
      <Text style={s.title}>Ticker</Text>
      <Text style={s.caption}>Connection check</Text>
      <View style={s.row}>
        <Text style={s.text}>Mobile app</Text>
        <Text style={s.ok}>Running</Text>
      </View>
      <View style={s.row}>
        <Text style={s.text}>Local API</Text>
        <Text accessibilityLiveRegion="polite" style={status === 'Connected' ? s.ok : s.text}>
          {status}
        </Text>
      </View>
      <Pressable accessibilityRole="button" onPress={() => retry((n) => n + 1)} style={s.button}>
        <Text style={s.action}>Check again</Text>
      </Pressable>
    </SafeAreaView>
  )
}
const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: night.bg, justifyContent: 'center', paddingHorizontal: 28 },
  label: { color: night.muted, letterSpacing: 2, fontSize: 12, fontWeight: '600' },
  title: { color: night.ink, fontWeight: '700', fontSize: 42, letterSpacing: -1, marginTop: 8 },
  caption: { color: night.muted, fontSize: 18, marginBottom: 32 },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    paddingVertical: 18,
    borderTopWidth: 1,
    borderColor: night.line,
  },
  text: { color: night.ink, fontSize: 16 },
  ok: { color: night.accent, fontSize: 16 },
  button: {
    backgroundColor: night.button,
    alignItems: 'center',
    padding: 16,
    borderRadius: 10,
    marginTop: 24,
  },
  action: { color: night.onButton, fontSize: 16, fontWeight: '600' },
})
