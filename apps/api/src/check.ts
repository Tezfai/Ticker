import { config } from './config.js'

const { SUPABASE_URL: url, SUPABASE_PUBLISHABLE_KEY: key } = config(process.env)
if (!url) throw new Error('Supabase is unconfigured. See README.md.')
const path = key ? 'settings' : '.well-known/jwks.json'
const response = await fetch(`${url}/auth/v1/${path}`, {
  headers: key ? { apikey: key } : {},
  redirect: 'error',
  signal: AbortSignal.timeout(8000),
})
if (!response.ok || !response.headers.get('content-type')?.includes('application/json'))
  throw new Error(`Supabase check failed: ${response.status}`)
const body = await response.json()
if (key && !body.external) throw new Error('Unexpected settings response')
if (!key && !Array.isArray(body.keys)) throw new Error('Unexpected public endpoint response')
console.log(
  key
    ? 'Supabase accepted the publishable key.'
    : 'Supabase public endpoint reachable. No publishable key tested.',
)
