/// <reference types="node" />
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createClient } from '@supabase/supabase-js'
import { emailCallback } from '../src/model'
import { sessionStore } from '../src/sessionStore'

// Use the installed Auth client with an in-memory device vault and a local
// HTTP fixture. No network, project credentials, accounts or email are needed.
for (const flow of ['signup', 'resend', 'recover']) {
  test(`email link round trip for ${flow} survives an app restart`, async () => {
    const vault = new Map<string, string>()
    const storage = sessionStore({
      async getItemAsync(k) {
        return vault.get(k) ?? null
      },
      async setItemAsync(k, v) {
        vault.set(k, v)
      },
      async deleteItemAsync(k) {
        vault.delete(k)
      },
    })
    const url = 'exp://dev-pc.local:8081/--/auth/email'
    const email = 'fixture@example.invalid'
    const user = { id: 'test-id', email }
    const requests: string[] = []
    function device() {
      return createClient('https://fixture.invalid', 'fixture', {
        auth: { storage, flowType: 'pkce', autoRefreshToken: false, detectSessionInUrl: false },
        global: {
          async fetch(input, init) {
            const endpoint = new URL(String(input))
            const path = endpoint.pathname.split('/').at(-1) ?? ''
            requests.push(path)
            const body = JSON.parse(String(init?.body))
            if (path === 'token') {
              assert.equal(endpoint.searchParams.get('grant_type'), 'pkce')
              assert.equal(body.auth_code, 'fixture-code')
              assert.ok(body.code_verifier)
              return Response.json({
                access_token: 'test-access',
                refresh_token: 'test-refresh',
                expires_in: 3600,
                token_type: 'bearer',
                user,
              })
            }
            assert.equal(path, flow)
            assert.equal(endpoint.searchParams.get('redirect_to'), url)
            assert.equal(body.code_challenge_method, 's256')
            return Response.json(flow === 'signup' ? user : {})
          },
        },
      }).auth
    }
    const before = device()
    const options = { emailRedirectTo: url }
    const sent =
      flow === 'recover'
        ? await before.resetPasswordForEmail(email, { redirectTo: url })
        : flow === 'resend'
          ? await before.resend({ type: 'signup', email, options })
          : await before.signUp({ email, password: 'fixture-only', options })
    assert.equal(sent.error, null)
    const after = device()
    const events: string[] = []
    const { data } = after.onAuthStateChange((event) => {
      events.push(event)
    })
    const callback = emailCallback(`${url}?code=fixture-code`, url)
    assert.ok(callback?.code)
    const result = await after.exchangeCodeForSession(callback.code)
    data.subscription.unsubscribe()
    assert.equal(result.error, null)
    assert.deepEqual(requests, [flow, 'token'])
    assert.equal(events.at(-1), flow === 'recover' ? 'PASSWORD_RECOVERY' : 'SIGNED_IN')
  })
}
