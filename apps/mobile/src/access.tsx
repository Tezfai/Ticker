import KeyRound from 'lucide-react-native/icons/key-round'
import LockKeyhole from 'lucide-react-native/icons/lock-keyhole'
import Mail from 'lucide-react-native/icons/mail'
import { useEffect, useState } from 'react'
import { ScrollView, Text, useWindowDimensions, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import {
  availableProviders,
  client,
  emailRedirectTo,
  logOut,
  type Provider,
  socialSignIn,
} from './client'
import { emailIssue, friendlyError, passwordIssue } from './model'
import { Skyline } from './skyline'
import {
  Brand,
  Button,
  Field,
  Heading,
  Link,
  Notice,
  Screen,
  s,
  ThemeSwitch,
  useColors,
} from './ui'

type Mode = 'welcome' | 'signup' | 'signin' | 'verify' | 'forgot' | 'reset'
const useCodes = process.env.EXPO_PUBLIC_AUTH_EMAIL_MODE === 'code'
const signupOptions = useCodes ? {} : { emailRedirectTo }
const recoveryOptions = useCodes ? {} : { redirectTo: emailRedirectTo }
export function Welcome({ join, login }: { join: () => void; login: () => void }) {
  const c = useColors()
  const { width, height } = useWindowDimensions()
  const size = Math.min(56, Math.max(38, width * 0.119))
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.bg }}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ flexGrow: 1, maxWidth: 540, width: '100%', alignSelf: 'center' }}
      >
        <View style={s.header}>
          <Brand />
          <ThemeSwitch />
        </View>
        <View
          style={{
            height: Math.min(width * 0.8, 410, Math.max(200, height * 0.39)),
            marginTop: 'auto',
            marginBottom: 'auto',
          }}
        >
          <Skyline light={c.light} background={c.bg} />
        </View>
        <View style={{ paddingHorizontal: 26, paddingTop: 4, paddingBottom: 16 }}>
          <Text
            accessibilityRole="header"
            style={{
              color: c.ink,
              fontWeight: '600',
              fontSize: size,
              lineHeight: size * 1.06,
              letterSpacing: -size * 0.052,
            }}
          >
            Crypto, in{'\n'}
            <Text style={{ color: c.accent }}>perspective.</Text>
          </Text>
          <Text
            style={{
              color: c.muted,
              fontSize: 17,
              lineHeight: 25,
              marginTop: 16,
              marginBottom: 30,
              letterSpacing: -0.2,
            }}
          >
            Follow coins, read the news, and compare notes with other crypto investors.
          </Text>
          <Button label="Create account" onPress={join} arrow />
          <View style={[s.row, { justifyContent: 'center', marginTop: 12, gap: 5 }]}>
            <Text style={[s.small, { color: c.muted }]}>Already have an account?</Text>
            <Link label="Sign in" onPress={login} />
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  )
}

const titles = {
  signup: 'Create account',
  signin: 'Welcome back',
  verify: 'Check your email',
  forgot: 'Reset password',
  reset: 'Check your email',
}
const labels = {
  signup: 'Create account',
  signin: 'Sign in',
  verify: 'Verify email',
  forgot: useCodes ? 'Send reset code' : 'Send reset link',
  reset: 'Verify code',
}

export function Access() {
  const c = useColors()
  const [mode, setMode] = useState<Mode>('welcome')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')
  const [providers, setProviders] = useState<Provider[]>([])
  const [until, setUntil] = useState(0)
  const [now, setNow] = useState(Date.now)
  const seconds = Math.max(0, Math.ceil((until - now) / 1000))
  useEffect(() => {
    const controller = new AbortController()
    availableProviders(controller.signal)
      .then(setProviders)
      .catch(() => {})
    return () => controller.abort()
  }, [])
  useEffect(() => {
    if (!until) return
    const timer = setInterval(() => {
      const t = Date.now()
      setNow(t)
      if (t >= until) clearInterval(timer)
    }, 1000)
    return () => clearInterval(timer)
  }, [until])

  function go(next: Mode) {
    setError('')
    setInfo('')
    setPassword('')
    setCode('')
    setMode(next)
  }
  function cooldown() {
    setNow(Date.now())
    setUntil(Date.now() + 60000)
  }
  async function run(action: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setError('')
    setInfo('')
    try {
      await action()
    } catch (e) {
      if ((e as { code?: string })?.code === 'email_not_confirmed') {
        go('verify')
        setInfo('Verify with the most recent email or request another one.')
      } else setError(friendlyError(e))
    } finally {
      setBusy(false)
    }
  }
  if (mode === 'welcome') return <Welcome join={() => go('signup')} login={() => go('signin')} />
  const signup = mode === 'signup'
  const signin = mode === 'signin'
  const check = mode === 'verify' || mode === 'reset'
  const address = email.trim()
  const note = {
    signup: 'Use your email to get started with Ticker.',
    signin: 'Sign in to your Ticker account.',
    verify: useCodes
      ? `If ${address} is new to Ticker, enter the code we sent. If you already verified it, no email is sent. Sign in instead.`
      : `If ${address} is new to Ticker, open the link we sent on this phone. If you already verified it, no email is sent. Sign in instead.`,
    forgot: useCodes
      ? 'Enter your account email to request a one-time recovery code.'
      : 'Enter your account email to get a password reset link.',
    reset: useCodes
      ? `If an account exists for ${address}, check your email for a recovery code.`
      : `If an account exists for ${address}, open the reset link on this phone to choose a new password.`,
  }[mode]
  const back = () => {
    if (!busy)
      go(
        check ? (mode === 'reset' ? 'forgot' : 'signin') : mode === 'forgot' ? 'signin' : 'welcome',
      )
  }
  function submit() {
    if (busy || (check && !useCodes)) return
    const issue =
      emailIssue(address) ||
      (signup ? passwordIssue(password) : signin && !password ? 'Enter your password.' : null)
    if (issue) {
      setError(issue)
      return
    }
    if (check && !/^\d{6,10}$/.test(code.trim())) {
      setError('Enter the numeric code from your email.')
      return
    }
    void run(async () => {
      const auth = client().auth
      if (mode === 'signup') {
        const { data, error } = await auth.signUp({
          email: address,
          password,
          options: signupOptions,
        })
        if (error) throw error
        if (!data.session) {
          cooldown()
          go('verify')
        }
      } else if (mode === 'signin') {
        const { error } = await auth.signInWithPassword({ email: address, password })
        if (error) throw error
      } else if (mode === 'forgot') {
        const { error } = await auth.resetPasswordForEmail(address, recoveryOptions)
        if (error) throw error
        cooldown()
        go('reset')
      } else {
        const { error } = await auth.verifyOtp({
          email: address,
          token: code.trim(),
          type: mode === 'reset' ? 'recovery' : 'email',
        })
        if (error) throw error
      }
    })
  }
  function resend() {
    void run(async () => {
      const auth = client().auth
      const { error } =
        mode === 'reset'
          ? await auth.resetPasswordForEmail(address, recoveryOptions)
          : await auth.resend({ email: address, type: 'signup', options: signupOptions })
      if (error) throw error
      cooldown()
      setInfo(
        mode === 'verify'
          ? 'If this address still needs verifying, a new email is on its way.'
          : 'Check your inbox for a new message.',
      )
    })
  }
  return (
    <Screen key={mode} back={back}>
      <View style={{ paddingTop: 24, paddingBottom: 6, gap: 22 }}>
        {check ? (
          <View
            style={{
              backgroundColor: c.tint,
              width: 60,
              height: 60,
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: 30,
            }}
          >
            <Mail size={27} color={c.accent} />
          </View>
        ) : null}
        <Heading title={titles[mode]} note={note} />
      </View>
      {check && !useCodes ? null : check ? (
        <Field
          label="Verification code"
          placeholder="Enter code"
          value={code}
          onChangeText={setCode}
          icon={<KeyRound size={19} color={c.muted} />}
          autoComplete="one-time-code"
          keyboardType="number-pad"
          maxLength={10}
          editable={!busy}
          onSubmitEditing={submit}
        />
      ) : (
        <Field
          label="Email address"
          placeholder="you@example.com"
          icon={<Mail color={c.muted} size={19} />}
          autoComplete="email"
          keyboardType="email-address"
          textContentType="emailAddress"
          value={email}
          onChangeText={setEmail}
          editable={!busy}
          onSubmitEditing={mode === 'forgot' ? submit : undefined}
        />
      )}
      {signup || signin ? (
        <View style={{ gap: 6 }}>
          <Field
            label="Password"
            password
            placeholder={signup ? 'At least 8 characters' : 'Enter your password'}
            textContentType={signup ? 'newPassword' : 'password'}
            autoComplete={signup ? 'new-password' : 'current-password'}
            value={password}
            onChangeText={setPassword}
            icon={<LockKeyhole size={18} color={c.muted} />}
            editable={!busy}
            returnKeyType="go"
            onSubmitEditing={submit}
          />
          {signin ? (
            <View style={{ alignSelf: 'flex-end' }}>
              <Link label="Forgot password?" disabled={busy} onPress={() => go('forgot')} />
            </View>
          ) : null}
        </View>
      ) : null}
      {error ? <Notice message={error} /> : info ? <Notice message={info} positive /> : null}
      {!check || useCodes ? (
        <Button label={labels[mode]} onPress={submit} busy={busy} arrow />
      ) : null}
      {check ? (
        <Button
          secondary
          busy={busy && !useCodes}
          label={seconds ? `Resend in ${seconds}s` : 'Resend email'}
          disabled={busy || seconds > 0}
          onPress={resend}
        />
      ) : null}
      {check ? (
        <Link
          label={mode === 'verify' ? 'Already verified? Sign in' : 'Back to sign in'}
          disabled={busy}
          onPress={() => go('signin')}
        />
      ) : null}
      {(signup || signin) && providers.length ? (
        <View style={{ gap: 12 }}>
          <View style={s.row}>
            <View style={{ backgroundColor: c.line, flex: 1, height: 1 }} />
            <Text style={{ color: c.muted }}>or</Text>
            <View style={{ backgroundColor: c.line, flex: 1, height: 1 }} />
          </View>
          {providers.map((p) => (
            <Button
              key={p}
              secondary
              disabled={busy}
              onPress={() => void run(() => socialSignIn(p))}
              label={p === 'apple' ? 'Continue with Apple' : 'Continue with Google'}
            />
          ))}
        </View>
      ) : null}
      {signup || signin ? (
        <View style={[s.row, { justifyContent: 'center', gap: 6, flexWrap: 'wrap' }]}>
          <Text style={[s.small, { color: c.muted }]}>
            {signup ? 'Already have an account?' : 'New to Ticker?'}
          </Text>
          <Link
            label={signup ? 'Sign in' : 'Create account'}
            disabled={busy}
            onPress={() => go(signup ? 'signin' : 'signup')}
          />
        </View>
      ) : null}
    </Screen>
  )
}

export function Recovery({ done }: { done: () => void }) {
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function finish(cancel: boolean) {
    if (busy) return
    const issue = passwordIssue(password)
    if (!cancel && issue) {
      setError(issue)
      return
    }
    setBusy(true)
    try {
      if (cancel) {
        await logOut()
        return
      }
      const { error } = await client().auth.updateUser({ password })
      if (error) throw error
      done()
    } catch (e) {
      setError(friendlyError(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Screen>
      <Heading title="New password" note="Choose a new password for your Ticker account." />
      <Field
        label="New password"
        password
        value={password}
        onChangeText={setPassword}
        textContentType="newPassword"
        placeholder="At least 8 characters"
      />
      {error ? <Notice message={error} /> : null}
      <Button label="Update password" busy={busy} onPress={() => void finish(false)} />
      <Link label="Cancel and sign out" disabled={busy} onPress={() => void finish(true)} />
    </Screen>
  )
}
