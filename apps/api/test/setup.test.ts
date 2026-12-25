import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createApi } from '../src/app.js'
import { config } from '../src/config.js'

test('health is local and independent of cloud configuration', async (t) => {
  const api = createApi()
  t.after(() => api.close())
  const response = await api.inject({ url: '/health' })
  assert.equal(response.statusCode, 200)
  assert.deepEqual(response.json(), { service: 'ticker-api', status: 'ok' })
})
test('local defaults and config rejection', () => {
  assert.equal(config({}).HOST, '127.0.0.1')
  assert.throws(() => config({ PORT: '70000' }))
  const url = 'https://abcdefghijklmnopqrst.supabase.co'
  const key = `sb_publishable_${'x'.repeat(20)}`
  assert.equal(config({ SUPABASE_URL: url }).SUPABASE_URL, url)
  assert.throws(() => config({ SUPABASE_PUBLISHABLE_KEY: key }))
  assert.throws(() => config({ SUPABASE_URL: url, SUPABASE_PUBLISHABLE_KEY: 'sb_secret_invalid' }))
  assert.throws(() => config({ SUPABASE_URL: `${url}.invalid`, SUPABASE_PUBLISHABLE_KEY: key }))
  assert.equal(config({ SUPABASE_URL: url, SUPABASE_PUBLISHABLE_KEY: key }).PORT, 3100)
})
