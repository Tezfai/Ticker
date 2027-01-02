/// <reference types="node" />
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { redirectSystemPath } from '../app/+native-intent'
import {
  blankProfile,
  companies,
  emailCallback,
  emailIssue,
  friendlyError,
  identityIssue,
  maxSymbols,
  normalizeProfile,
  passwordIssue,
  searchCompanies,
  toggle,
} from '../src/model'
import { sessionStore } from '../src/sessionStore'

test('email returns accept a single code only on this app’s exact redirect', () => {
  const go = 'exp://dev-pc.local:8081/--/auth/email'
  const native = 'ticker://auth/email'
  for (const base of [go, native]) {
    const path = `${base}?code=abc-123_test`
    assert.deepEqual(emailCallback(path, base), { code: 'abc-123_test' })
    assert.equal(redirectSystemPath({ path, initial: true }), '/')
    assert.equal(redirectSystemPath({ path, initial: false }), '/')
    for (const invalid of [
      '',
      '?code=',
      '?code=a&code=b',
      '?error=expired',
      '#access_token=sample',
      '?code=abc#access_token=sample',
      '?code=%2F',
    ]) {
      assert.deepEqual(emailCallback(base + invalid, base), { error: true })
    }
  }
  assert.equal(emailCallback(`${go}?code=abc`, native), null)
  assert.equal(emailCallback(`${native}-other?code=abc`, native), null)
  assert.equal(emailCallback('ticker://auth/callback?code=abc', native), null)
  assert.equal(emailCallback(null, native), null)
  assert.equal(redirectSystemPath({ path: '/diagnostics', initial: true }), '/diagnostics')
})

test('default email restrictions offer the right next step', () => {
  assert.match(friendlyError({ code: 'email_address_not_authorized' }), /project team/)
  for (const message of ['Error sending confirmation email', 'Error sending recovery email'])
    assert.match(
      friendlyError({ code: 'unexpected_failure', status: 500, message }),
      /owner’s address/,
    )
  assert.match(friendlyError({ code: 'over_email_send_rate_limit', status: 429 }), /Email limit/)
})

test('onboarding accepts a normalized identity with private fields unanswered', () => {
  const p = { ...blankProfile, display_name: '  Zoë  ', username: ' @ZoE_29 ' }
  assert.equal(identityIssue(p), null)
  assert.deepEqual(normalizeProfile(p), {
    ...blankProfile,
    display_name: 'Zoë',
    username: 'zoe_29',
  })
  assert.equal(p.username, ' @ZoE_29 ')
  for (const username of ['me', '1name', '_dash', 'my.name', 'name!', 'x'.repeat(25)])
    assert.ok(identityIssue({ ...p, username }))
  for (const display_name of ['  ', 'x'.repeat(51)])
    assert.ok(identityIssue({ ...p, display_name }))
  assert.equal(identityIssue({ ...p, username: 'x'.repeat(24) }), null)
})

test('search matches companies and symbols without duplicating a choice', () => {
  assert.deepEqual(searchCompanies(' nVIdia '), [['NVDA', 'NVIDIA']])
  assert.deepEqual(searchCompanies('brk.b'), [['BRK.B', 'Berkshire Hathaway']])
  assert.deepEqual(searchCompanies('unlisted company'), [])
  assert.ok(companies.length > maxSymbols)
  assert.equal(new Set(companies.map(([symbol]) => symbol)).size, companies.length)
  const original = ['NVDA']
  const changed = toggle(original, 'AAPL')
  assert.deepEqual(changed, ['NVDA', 'AAPL'])
  assert.deepEqual(toggle(changed, 'AAPL'), original)
  assert.deepEqual(original, ['NVDA'])
})

test('email and password checks reject invalid and oversized values', () => {
  assert.equal(emailIssue('  someone+app@example.org '), null)
  for (const input of ['', 'person', 'a@b@c.com', 'a b@c.com']) assert.ok(emailIssue(input))
  assert.ok(passwordIssue('1234567'))
  assert.equal(passwordIssue('1'.repeat(8)), null)
  assert.equal(passwordIssue('é'.repeat(36)), null)
  assert.ok(passwordIssue('é'.repeat(37)))
  assert.ok(passwordIssue('x'.repeat(73)))
})

test('errors show recovery actions and never echo server details', () => {
  assert.match(friendlyError({ code: '23505' }), /username/)
  assert.match(friendlyError({ code: 'otp_expired' }), /new code/)
  assert.match(friendlyError({ status: 429 }), /Wait/)
  for (const e of [
    new Error('internal detail'),
    { code: 'unknown', message: 'internal detail' },
    null,
  ])
    assert.doesNotMatch(friendlyError(e), /internal detail/)
})

function fixture() {
  const items = new Map<string, string>()
  const store = sessionStore({
    async getItemAsync(k) {
      return items.get(k) ?? null
    },
    async setItemAsync(k, v) {
      assert.ok(Buffer.byteLength(v) <= 1800)
      items.set(k, v)
    },
    async deleteItemAsync(k) {
      items.delete(k)
    },
  })
  return { items, store }
}

test('secure storage splits long sessions without corrupting Unicode and clears both slots', async () => {
  const { store, items } = fixture()
  const value = '📱é%'.repeat(700)
  assert.equal(await store.getItem('session'), null)
  await store.setItem('session', value)
  assert.ok(items.size > 3)
  assert.equal(await store.getItem('session'), value)
  await store.setItem('session', 'refreshed')
  assert.equal(await store.getItem('session'), 'refreshed')
  assert.equal(items.size, 3)
  await store.removeItem('session')
  assert.equal(items.size, 0)
})

test('an interrupted refresh preserves the last complete session', async () => {
  const items = new Map<string, string>()
  const store = sessionStore({
    async getItemAsync(k) {
      return items.get(k) ?? null
    },
    async setItemAsync(k, v) {
      if (k.endsWith('.b.1')) throw new Error('write interrupted')
      items.set(k, v)
    },
    async deleteItemAsync(k) {
      items.delete(k)
    },
  })
  await store.setItem('session', 'previous')
  await assert.rejects(store.setItem('session', 'a'.repeat(3200)), /write interrupted/)
  assert.equal(await store.getItem('session'), 'previous')
  await store.removeItem('session')
  assert.equal(items.size, 0)
})

test('closing the app at any point of a save leaves the old or the new record', async () => {
  const [older, newer] = ['a'.repeat(4000), 'b'.repeat(5500)]
  const phone = (disk: Map<string, string>, life = Number.POSITIVE_INFINITY) => {
    let left = life
    const step = () => {
      if (left-- <= 0) throw new Error('closed')
    }
    return sessionStore({
      async getItemAsync(k) {
        step()
        return disk.get(k) ?? null
      },
      async setItemAsync(k, v) {
        step()
        disk.set(k, v)
      },
      async deleteItemAsync(k) {
        step()
        disk.delete(k)
      },
    })
  }
  const before = new Map<string, string>()
  await phone(before).setItem('book', older)
  const seen = new Set<string | null>()
  for (let life = 0; ; life++) {
    const disk = new Map(before)
    const closed = await phone(disk, life)
      .setItem('book', newer)
      .then(
        () => false,
        () => true,
      )
    const value = await phone(disk).getItem('book')
    assert.ok(value === older || value === newer, `damaged after ${life} steps`)
    seen.add(value)
    if (!closed) break
  }
  assert.equal(seen.size, 2)
})
