import AtSign from 'lucide-react-native/icons/at-sign'
import Camera from 'lucide-react-native/icons/camera'
import ChevronRight from 'lucide-react-native/icons/chevron-right'
import LogOut from 'lucide-react-native/icons/log-out'
import Pencil from 'lucide-react-native/icons/pencil'
import Search from 'lucide-react-native/icons/search'
import ShieldCheck from 'lucide-react-native/icons/shield-check'
import UserRound from 'lucide-react-native/icons/user-round'
import { useEffect, useState } from 'react'
import { ActivityIndicator, Image, Pressable, Text, View } from 'react-native'
import { BackupPage } from './backup-ui'
import { client, logOut } from './client'
import type { BlockedMember } from './community'
import { type Asset, assets, coinSearch, ids } from './crypto'
import { Home } from './crypto-home'
import { ResearchMetricsCard } from './metrics-ui'
import {
  blankProfile,
  experience,
  friendlyError,
  identityIssue,
  normalizeProfile,
  type Profile,
  toggle,
} from './model'
import { avatarLink, choosePhoto, readProfile, savePins, saveProfile } from './profiles'
import { AccountabilityCard } from './theses-ui'
import { Button, Checkmark, Field, Heading, Link, Notice, Screen, s, useColors } from './ui'
import { setActiveUsageUser } from './usage'

type Step = 1 | 2 | 3
type Member = { id: string; email?: string }
type EditorProps = {
  initial: Profile | null
  step: Step
  user: Member
  onClose: () => void
  onSave: (p: Profile, warning: string) => void
}

function Avatar({
  path,
  name,
  photo,
}: {
  path: string | null
  name: string
  photo?: string | null
}) {
  const c = useColors()
  const [uri, setUri] = useState('')
  useEffect(() => {
    let active = true
    setUri('')
    if (path && photo === undefined)
      avatarLink(path)
        .then((link) => {
          if (active) setUri(link)
        })
        .catch(() => {})
    return () => {
      active = false
    }
  }, [path, photo])
  const src = photo === undefined ? uri : photo
  return (
    <View
      style={{
        height: 88,
        width: 88,
        borderRadius: 44,
        backgroundColor: c.tint,
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
      }}
    >
      {src ? (
        <Image
          source={{ uri: src }}
          style={{ width: 88, height: 88 }}
          accessibilityLabel="Profile picture"
          onError={() => setUri('')}
        />
      ) : name.trim() ? (
        <Text style={{ fontSize: 34, color: c.accent, fontWeight: '600' }}>
          {Array.from(name.trim())[0].toUpperCase()}
        </Text>
      ) : (
        <UserRound size={35} color={c.accent} />
      )}
    </View>
  )
}

function Editor({ initial, step: startingStep, user, onClose, onSave }: EditorProps) {
  const c = useColors()
  const [step, setStep] = useState(startingStep)
  const [draft, setDraft] = useState(initial ?? blankProfile)
  const [query, setQuery] = useState('')
  const [photo, setPhoto] = useState<string | null>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const choices = coinSearch(query)
  const finish = !!initial || step === 3
  const set = (patch: Partial<Profile>) => {
    setDraft((current) => ({ ...current, ...patch }))
    setError('')
  }
  async function pick() {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const photo = await choosePhoto()
      if (photo) setPhoto(photo)
    } catch {
      setError('We couldn’t open that photo. Try a different image.')
    } finally {
      setBusy(false)
    }
  }
  async function submit() {
    if (busy) return
    const issue = identityIssue(draft)
    if (issue) {
      setStep(1)
      setError(issue)
      return
    }
    if (!finish) {
      setError('')
      setStep(step === 1 ? 2 : 3)
      return
    }
    setBusy(true)
    setError('')
    try {
      const data = await saveProfile(user.id, initial, normalizeProfile(draft), photo)
      onSave(data.profile, data.warning)
    } catch (e) {
      if ((e as { code?: string })?.code === '23505') setStep(1)
      setError(friendlyError(e))
    } finally {
      setBusy(false)
    }
  }
  async function back() {
    if (busy) return
    setError('')
    if (initial) {
      onClose()
      return
    }
    if (step > 1) {
      setStep(step === 3 ? 2 : 1)
      return
    }
    try {
      await logOut()
    } catch (e) {
      setError(friendlyError(e))
    }
  }
  const action = (
    <>
      {error ? <Notice message={error} /> : null}
      <Button
        label={initial ? 'Save changes' : finish ? 'Finish setup' : 'Continue'}
        arrow={!finish}
        busy={busy}
        onPress={() => void submit()}
      />
    </>
  )
  return (
    <Screen
      key={step}
      progress={initial ? undefined : step}
      back={step > 1 && !initial ? back : undefined}
      close={initial ? back : undefined}
      action={action}
    >
      {step === 1 ? (
        <>
          <Heading
            title={initial ? 'Edit profile' : 'Set up your profile'}
            note="Choose a name and a unique username for Ticker."
          />
          <View style={[s.row, { gap: 20 }]}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Choose profile photo"
              disabled={busy}
              onPress={pick}
            >
              <Avatar path={draft.avatar_path} name={draft.display_name} photo={photo} />
              <View
                style={{
                  backgroundColor: c.button,
                  borderWidth: 3,
                  borderColor: c.bg,
                  padding: 7,
                  borderRadius: 20,
                  position: 'absolute',
                  right: -5,
                  bottom: -3,
                }}
              >
                <Camera size={16} color={c.onButton} />
              </View>
            </Pressable>
            <View style={{ alignItems: 'flex-start' }}>
              <Link
                label={
                  photo || (draft.avatar_path && photo !== null) ? 'Change photo' : 'Add a photo'
                }
                onPress={pick}
                disabled={busy}
              />
              {photo || (draft.avatar_path && photo !== null) ? (
                <Link label="Remove photo" onPress={() => setPhoto(null)} disabled={busy} />
              ) : (
                <Text style={[s.small, { color: c.muted }]}>Optional</Text>
              )}
            </View>
          </View>
          <Field
            label="Display name"
            value={draft.display_name}
            autoCapitalize="words"
            autoComplete="name"
            placeholder="Your name"
            maxLength={50}
            onChangeText={(display_name) => set({ display_name })}
          />
          <View style={{ gap: 7 }}>
            <Field
              label="Username"
              value={draft.username}
              icon={<AtSign color={c.muted} size={19} />}
              maxLength={24}
              placeholder="username"
              onChangeText={(v) => set({ username: v.replace(/^@/, '').toLowerCase() })}
            />
            <Text style={[s.small, { color: c.muted }]}>
              3–24 characters. Start with a letter and use letters, numbers or underscores.
            </Text>
          </View>
          {!initial ? <Link label="Sign out" onPress={back} disabled={busy} /> : null}
        </>
      ) : step === 2 ? (
        <>
          <Heading
            title="Your experience"
            note="Optional and private. You can change this at any time."
          />
          <View style={{ gap: 10 }}>
            <Text style={[s.label, { color: c.ink }]}>Investing experience</Text>
            {(Object.keys(experience) as (keyof typeof experience)[]).map((k) => (
              <Pressable
                key={k}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: draft.experience === k }}
                style={[
                  s.row,
                  {
                    paddingHorizontal: 15,
                    paddingVertical: 13,
                    borderRadius: 13,
                    backgroundColor: draft.experience === k ? c.tint : c.panel,
                    borderWidth: 1,
                    borderColor: draft.experience === k ? c.accent : c.line,
                  },
                ]}
                onPress={() => set({ experience: draft.experience === k ? null : k })}
              >
                <Text style={[s.label, { color: c.ink, flex: 1 }]}>{experience[k]}</Text>
                <Checkmark selected={draft.experience === k} />
              </Pressable>
            ))}
          </View>
          <View style={{ gap: 8 }}>
            <Text style={[s.label, { color: c.ink }]}>Community privacy</Text>
            <Text style={[s.body, { color: c.muted }]}>
              Members see your username when you comment. Your pins, email and holdings stay
              private.
            </Text>
          </View>
        </>
      ) : (
        <>
          <Heading
            title="Pin your coins"
            note="Choose what appears on Home. Coins appear in the order you pin them."
          />
          <Field
            label="Search coins"
            placeholder="Coin or symbol"
            value={query}
            onChangeText={setQuery}
            clearButtonMode="while-editing"
            icon={<Search size={18} color={c.muted} />}
          />
          <View style={{ gap: 8 }}>
            <Text accessibilityLiveRegion="polite" style={[s.eyebrow, { color: c.accent }]}>
              {draft.coin_ids.length} OF {ids.length} PINNED
            </Text>

            {choices.length === 0 ? (
              <Text style={[s.body, { color: c.muted }]}>No match in the starter list.</Text>
            ) : null}
            {choices.map((id) => {
              const { symbol, name } = assets[id]
              const selected = draft.coin_ids.includes(id)
              return (
                <Pressable
                  key={symbol}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: selected }}
                  onPress={() => set({ coin_ids: toggle(draft.coin_ids, id) })}
                  style={[
                    s.row,
                    {
                      paddingVertical: 12,

                      borderBottomWidth: 1,
                      borderBottomColor: c.line,
                    },
                  ]}
                >
                  <Text
                    style={{
                      fontSize: 16,
                      fontWeight: '700',
                      color: selected ? c.accent : c.ink,
                      width: 72,
                    }}
                  >
                    {symbol}
                  </Text>
                  <Text style={[s.small, { flex: 1, color: c.muted }]}>{name}</Text>
                  <Checkmark selected={selected} />
                </Pressable>
              )
            })}
          </View>
        </>
      )}
    </Screen>
  )
}

function Details({
  label,
  summary,
  onPress,
}: {
  label: string
  summary: string
  onPress: () => void
}) {
  const c = useColors()
  return (
    <Pressable
      accessibilityRole="button"
      style={[s.row, { borderTopWidth: 1, borderColor: c.line, paddingVertical: 20 }]}
      onPress={onPress}
    >
      <View style={{ flex: 1, gap: 6 }}>
        <Text style={[s.label, { color: c.ink }]}>{label}</Text>
        <Text style={[s.small, { color: c.muted }]}>{summary}</Text>
      </View>
      <ChevronRight size={20} color={c.muted} />
    </Pressable>
  )
}
function BlockedMembers() {
  const c = useColors()
  const [rows, setRows] = useState<BlockedMember[]>([])
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    void Promise.resolve(client().rpc('ticker_blocks'))
      .then(({ data, error }) => {
        if (active && !error && Array.isArray(data)) setRows(data as BlockedMember[])
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [])

  async function unblock(username: string) {
    if (busy) return
    setBusy(username)
    setError('')
    try {
      const { error } = await client().rpc('ticker_unblock', { p_username: username })
      if (error) throw error
      setRows((list) => list.filter((row) => row.username !== username))
    } catch {
      setError('Couldn’t unblock that member. Try again.')
    } finally {
      setBusy('')
    }
  }

  if (!rows.length && !error) return null
  return (
    <View style={{ borderTopWidth: 1, borderColor: c.line, paddingTop: 18, gap: 10 }}>
      <Text style={[s.label, { color: c.ink }]}>Blocked members</Text>
      {error ? <Notice message={error} /> : null}
      {rows.map((row) => (
        <View
          key={row.username}
          style={[
            s.row,
            {
              justifyContent: 'space-between',
              paddingVertical: 10,
              borderTopWidth: 1,
              borderColor: c.line,
            },
          ]}
        >
          <Text style={[s.body, { color: c.ink }]}>@{row.username}</Text>
          <Link
            label={busy === row.username ? 'Unblocking…' : 'Unblock'}
            disabled={!!busy}
            onPress={() => void unblock(row.username)}
          />
        </View>
      ))}
    </View>
  )
}

export function Account({ user }: { user: Member }) {
  const c = useColors()
  const [profile, setProfile] = useState<Profile | null>()
  const [step, edit] = useState<Step | null>(null)
  const [reload, retry] = useState(0)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [home, setHome] = useState(true)
  const [backup, openBackup] = useState(false)
  useEffect(() => {
    setActiveUsageUser(user.id)
    return () => setActiveUsageUser(null)
  }, [user.id])
  // biome-ignore lint/correctness/useExhaustiveDependencies: reload retries the failed request
  useEffect(() => {
    let active = true
    setError('')
    readProfile(user.id)
      .then((p) => {
        if (active) setProfile(p)
      })
      .catch((e) => {
        if (active) setError(friendlyError(e))
      })
    return () => {
      active = false
    }
  }, [user.id, reload])
  async function exit() {
    setBusy(true)
    try {
      await logOut()
    } catch (e) {
      setError(friendlyError(e))
    } finally {
      setBusy(false)
    }
  }
  if (profile === undefined)
    return (
      <Screen center>
        {error ? (
          <>
            <Heading title="Profile unavailable" />
            <Notice message={error} />
            <Button label="Try again" onPress={() => retry((n) => n + 1)} />
            <Link label="Sign out" onPress={exit} />
          </>
        ) : (
          <ActivityIndicator color={c.accent} />
        )}
      </Screen>
    )
  if (step || profile === null)
    return (
      <Editor
        initial={profile}
        step={step ?? 1}
        user={user}
        onClose={() => edit(null)}
        onSave={(p, warning) => {
          setProfile(p)
          setError(warning)
          edit(null)
        }}
      />
    )
  if (home)
    return (
      <Home
        key={user.id}
        userId={user.id}
        username={profile.username}
        pins={profile.coin_ids}
        followed={profile.symbols}
        onProfile={() => setHome(false)}
        manage={() => edit(3)}
        onPins={async (pins, field = 'coin_ids') => {
          const saved = await savePins(user.id, pins, field)
          setProfile((p) => (p ? { ...p, [field]: saved } : p))
        }}
      />
    )
  if (backup) return <BackupPage userId={user.id} back={() => openBackup(false)} />
  return (
    <Screen back={() => setHome(true)}>
      <View style={{ alignItems: 'center', gap: 10, paddingVertical: 12 }}>
        <Avatar path={profile.avatar_path} name={profile.display_name} />
        <Text style={[s.title, { color: c.ink, textAlign: 'center' }]}>{profile.display_name}</Text>
        <Text style={[s.body, { color: c.muted }]}>@{profile.username}</Text>
        <Pressable
          accessibilityRole="button"
          style={[
            s.row,
            {
              minHeight: 44,
              paddingHorizontal: 16,
              borderWidth: 1,
              borderColor: c.line,
              borderRadius: 12,
            },
          ]}
          onPress={() => edit(1)}
        >
          <Pencil size={15} color={c.ink} />
          <Text style={[s.label, { color: c.ink }]}>Edit profile</Text>
        </Pressable>
      </View>
      <View>
        <Details
          label="Experience"
          summary={
            profile.experience ? experience[profile.experience] : 'Set your research preferences'
          }
          onPress={() => edit(2)}
        />
        <Details
          label="Pinned coins"
          summary={
            profile.coin_ids
              .map((id) => assets[id as Asset]?.symbol)
              .filter(Boolean)
              .join(' · ') || 'Choose coins'
          }
          onPress={() => edit(3)}
        />
        <Details
          label="Backup"
          summary="Save what is kept only on this phone, or load it on a new one"
          onPress={() => openBackup(true)}
        />
        <View style={[s.row, { paddingVertical: 20, borderTopWidth: 1, borderColor: c.line }]}>
          <ShieldCheck color={c.accent} size={21} />
          <Text style={[s.small, { color: c.muted, flex: 1 }]}>{user.email || 'Signed in'}</Text>
        </View>
        <AccountabilityCard userId={user.id} />
        <ResearchMetricsCard
          userId={user.id}
          watchlistSize={profile.coin_ids.length + profile.symbols.length}
        />
        <BlockedMembers />
      </View>
      {error ? <Notice message={error} /> : null}
      <Button
        label="Sign out"
        secondary
        busy={busy}
        onPress={exit}
        icon={<LogOut size={18} color={c.ink} />}
      />
    </Screen>
  )
}
