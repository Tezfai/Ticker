import { Directory, File, Paths } from 'expo-file-system'
import * as SecureStore from 'expo-secure-store'
import { shareAsync } from 'expo-sharing'
import Share2 from 'lucide-react-native/icons/share-2'
import { useEffect, useState } from 'react'
import { ActivityIndicator, Platform } from 'react-native'
import {
  BackupError,
  backupName,
  countOf,
  decodeBackup,
  encodeBackup,
  isEmpty,
  type Kept,
  loadKept,
  maxBackupBytes,
  type Part,
  partNames,
  parts,
  readKept,
} from './backup'
import { Card, Section, StyledText, Table } from './quant-parts'
import { Button, Heading, Link, Notice, Screen, useColors } from './ui'

const day = (at: string | number) =>
  new Date(at).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })
const names = (list: Part[]) => list.map((x) => partNames[x].toLowerCase()).join(', ')

/** A backup says what its owner holds, so earlier copies don't stay behind in the cache. */
function clearOld() {
  const folder = new Directory(Paths.cache, 'Backup')
  if (folder.exists) folder.delete()
}

async function shareBackup(text: string, name: string) {
  clearOld()
  const file = new File(Paths.cache, 'Backup', name)
  file.create({ intermediates: true })
  await file.write(text)
  await shareAsync(file.uri, {
    mimeType: 'application/json',
    UTI: 'public.json',
    dialogTitle: name,
  })
  // On Android the receiving app may still be reading, so that copy goes with the next backup.
  if (Platform.OS === 'ios') clearOld()
}

/** Any file can be chosen, because phones disagree about what kind of file this is. */
async function pickBackup() {
  const { result } = await File.pickFileAsync()
  if (!result) return null
  if (result.size > maxBackupBytes)
    throw new BackupError('This file is too large to be a Ticker backup. Nothing was changed.')
  const text = await result.text()
  // iOS hands over a copy. On Android this is the reader's own file, which has to stay.
  if (Platform.OS === 'ios')
    try {
      result.delete()
    } catch {}
  return decodeBackup(text, Date.now())
}

/** Saves what exists only on this phone to a file, and loads such a file. */
export function BackupPage({ userId, back }: { userId: string; back: () => void }) {
  const c = useColors()
  const [mine, setMine] = useState<Awaited<ReturnType<typeof readKept>>>()
  const [found, setFound] = useState<{ savedAt: string; kept: Kept }>()
  const [loaded, setLoaded] = useState<Awaited<ReturnType<typeof loadKept>>>()
  const [shared, setShared] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, warn] = useState('')
  useEffect(() => {
    let active = true
    readKept(SecureStore, userId, Date.now())
      .then((x) => {
        if (active) setMine(x)
      })
      .catch(() => {
        if (active) warn('Couldn’t read what is on this phone. Go back and open this page again.')
      })
    return () => {
      active = false
    }
  }, [userId])

  async function run(job: () => Promise<void>, failed: string) {
    if (busy) return
    setBusy(true)
    warn('')
    try {
      await job()
    } catch (e) {
      warn(e instanceof BackupError ? e.message : failed)
    } finally {
      setBusy(false)
    }
  }
  const save = () =>
    run(async () => {
      if (!mine) return
      await shareBackup(encodeBackup(mine.kept, Date.now()), backupName(Date.now()))
      setShared(true)
    }, 'Couldn’t make the backup. Try again.')
  const choose = () =>
    run(async () => {
      const file = await pickBackup()
      if (file) setFound(file)
    }, 'Couldn’t open that file. Nothing was changed.')
  const load = () =>
    run(async () => {
      if (!found) return
      setLoaded(await loadKept(SecureStore, userId, found.kept, Date.now()))
    }, 'Loading stopped before it finished. Try again with the same file. It won’t add anything twice.')
  const notice = error ? <Notice message={error} /> : null

  if (loaded) {
    const counts = countOf(loaded.kept)
    const left = Object.values(loaded.left).reduce((sum, n) => sum + n, 0)
    return (
      <Screen key="done" back={back} action={<Button label="Done" onPress={back} />}>
        <Heading title="Backup loaded" note="This is what your phone has now." />
        <Table
          head={['', 'On this phone']}
          width={110}
          rows={parts.map((x) => ({ label: partNames[x], cells: [{ text: String(counts[x]) }] }))}
        />
        {left ? (
          <StyledText as="body">
            {left === 1 ? '1 item' : `${left} items`} from the file didn’t fit, because your lists
            are full. Nothing that was on this phone was removed to make room.
          </StyledText>
        ) : null}
      </Screen>
    )
  }

  if (found && mine) {
    const [file, phone] = [countOf(found.kept), countOf(mine.kept)]
    const broken = mine.damaged.filter((x) => file[x] > 0)
    return (
      <Screen
        key="found"
        back={() => {
          setFound(undefined)
          warn('')
        }}
        backDisabled={busy}
        action={
          <>
            {notice}
            <Button
              label="Load this backup"
              busy={busy}
              disabled={busy || isEmpty(found.kept)}
              onPress={() => void load()}
            />
          </>
        }
      >
        <Heading title="Load this backup?" note={`Saved on ${day(found.savedAt)}`} />
        <Table
          head={['', 'In the file', 'On this phone']}
          width={92}
          rows={parts.map((x) => ({
            label: partNames[x],
            cells: [{ text: String(file[x]) }, { text: String(phone[x]) }],
          }))}
        />
        <Card>
          <StyledText as="title">What will happen</StyledText>
          <StyledText as="body">
            {isEmpty(found.kept)
              ? 'This backup is empty, so there is nothing to load.'
              : !file.holdings
                ? 'The file has no holdings, so the ones on this phone stay as they are.'
                : phone.holdings
                  ? 'The holdings on this phone will be replaced by the ones in the file, with what you paid. This can’t be undone.'
                  : 'The holdings in the file will be put on this phone, with what you paid.'}
          </StyledText>
          {broken.length ? (
            <StyledText as="body">
              {`Ticker can’t read your ${names(broken)} on this phone. They will be replaced too.`}
            </StyledText>
          ) : null}
          {isEmpty(found.kept) ? null : (
            <StyledText as="body">
              Theses, alerts, saved stories and strategy tests are added to what is already here.
              None are removed or doubled.
            </StyledText>
          )}
          {file.history && phone.history ? (
            <StyledText as="body">
              {file.history > phone.history
                ? 'The history in the file is longer, so it replaces the one on this phone.'
                : 'The history on this phone is at least as long as the one in the file, so it stays.'}
            </StyledText>
          ) : null}
        </Card>
      </Screen>
    )
  }

  const empty = !mine || isEmpty(mine.kept)
  const counts = mine && countOf(mine.kept)
  return (
    <Screen
      key="start"
      back={back}
      backDisabled={busy}
      action={
        <>
          {notice}
          <Button
            label="Save a backup"
            icon={<Share2 size={18} color={c.onButton} />}
            busy={busy}
            disabled={busy || empty}
            onPress={() => void save()}
          />
          <Link label="Load a backup" disabled={busy || !mine} onPress={() => void choose()} />
        </>
      }
    >
      <Heading
        title="Backup"
        note="These are kept only on this phone. Save them to a file, and you can load them on a new one."
      />
      {counts ? (
        <Table
          head={['', 'On this phone']}
          width={110}
          rows={parts.map((x) => ({ label: partNames[x], cells: [{ text: String(counts[x]) }] }))}
        />
      ) : error ? null : (
        <ActivityIndicator color={c.accent} />
      )}
      {mine?.damaged.length ? (
        <Notice
          message={`Ticker can’t read your ${names(mine.damaged)} on this phone, so a backup will leave them out.`}
        />
      ) : null}
      {mine && empty ? (
        <StyledText>There is nothing to save yet. You can still load a backup.</StyledText>
      ) : null}
      {shared ? (
        <StyledText as="body">
          Check that the file is where you wanted it. Ticker can’t see whether it was saved.
        </StyledText>
      ) : null}
      <Card>
        <StyledText as="title">Keep the file private</StyledText>
        <StyledText as="body">
          It isn’t locked. Anyone who opens it can read what you own, what you paid and your theses.
          It goes only where you send it, and Ticker’s servers never get it.
        </StyledText>
      </Card>
      <Section title="Good to know">
        <StyledText>
          A backup doesn’t update itself, so save a new one after changes. Your profile and pins
          come back when you sign in, so they aren’t in the file. Followed strategies and the paper
          bot stay on your computer.
        </StyledText>
      </Section>
    </Screen>
  )
}
