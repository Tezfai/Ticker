import { starterPins } from './crypto'
export const sectors = [
  'Technology',
  'Healthcare',
  'Energy',
  'Finance',
  'Industrials',
  'Consumer',
  'Real estate',
  'Utilities',
] as const
export const experience = {
  new: 'Getting started',
  regular: 'Some experience',
  experienced: 'Experienced',
} as const

// US companies available in Markets. Keep symbols aligned with the SEC issuer directory.
export const companies = [
  ['AAPL', 'Apple'],
  ['NVDA', 'NVIDIA'],
  ['MSFT', 'Microsoft'],
  ['AMZN', 'Amazon'],
  ['GOOGL', 'Alphabet'],
  ['TSLA', 'Tesla'],
  ['META', 'Meta Platforms'],
  ['AMD', 'Advanced Micro Devices'],
  ['BRK.B', 'Berkshire Hathaway'],
  ['AVGO', 'Broadcom'],
  ['COST', 'Costco'],
  ['DIS', 'Walt Disney'],
  ['JPM', 'JPMorgan Chase'],
  ['JNJ', 'Johnson & Johnson'],
  ['KO', 'Coca-Cola'],
  ['LLY', 'Eli Lilly'],
  ['MA', 'Mastercard'],
  ['NEE', 'NextEra Energy'],
  ['NFLX', 'Netflix'],
  ['PLD', 'Prologis'],
  ['V', 'Visa'],
  ['WMT', 'Walmart'],
  ['XOM', 'Exxon Mobil'],
  ['CAT', 'Caterpillar'],
] as const

export type Profile = {
  coin_ids: string[]
  display_name: string
  username: string
  avatar_path: string | null
  experience: keyof typeof experience | null
  interests: string[]
  symbols: string[]
  issuer_relationship: boolean | null
  paid_promotion: boolean | null
}

export const blankProfile: Profile = {
  coin_ids: [...starterPins],
  display_name: '',
  username: '',
  avatar_path: null,
  experience: null,
  interests: [],
  symbols: [],
  issuer_relationship: null,
  paid_promotion: null,
}
export function normalizeProfile(p: Profile): Profile {
  return {
    ...p,
    display_name: p.display_name.trim(),
    username: p.username.trim().replace(/^@/, '').toLowerCase(),
  }
}
export function identityIssue(p: Profile) {
  const { display_name: name, username } = normalizeProfile(p)
  if (!name || name.length > 50) return 'Enter a display name of up to 50 characters.'
  if (!/^[a-z][a-z0-9_]{2,23}$/.test(username))
    return 'Start your username with a letter. Use 3–24 letters, numbers or underscores.'
  return null
}
export const maxSymbols = 15
export function toggle(items: string[], choice: string) {
  return items.includes(choice) ? items.filter((item) => item !== choice) : [...items, choice]
}
export function searchCompanies(query: string) {
  const term = query.trim().toLowerCase()
  return companies.filter(
    ([symbol, name]) => symbol.toLowerCase().includes(term) || name.toLowerCase().includes(term),
  )
}
export function emailIssue(email: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ? null : 'Enter a valid email address.'
}
export function passwordIssue(password: string) {
  if (password.length < 8) return 'Use at least 8 characters for your password.'
  if (new TextEncoder().encode(password).length > 72)
    return 'Your password is too long. Use up to 72 bytes.'
  return null
}
export function friendlyError(err: unknown) {
  const error = err as { code?: string; status?: number; message?: string } | null
  switch (error?.code) {
    case '23505':
      return 'That username is taken. Try a different one.'
    case 'invalid_credentials':
      return 'Your email or password is incorrect. Please try again.'
    case 'email_not_confirmed':
      return 'Verify your email before signing in.'
    case 'weak_password':
      return 'Choose a stronger password that is hard to guess.'
    case 'same_password':
      return 'Choose a password different from your old one.'
    case 'otp_expired':
      return 'This code is invalid or expired. Request a new code.'
    case 'email_address_invalid':
      return 'Check the email address and try again.'
    case 'email_address_not_authorized':
      return 'This development version can only email members of the Ticker project team.'
    case 'signup_disabled':
      return 'Registration is currently unavailable.'
    case 'over_email_send_rate_limit':
      return 'Email limit reached. Try again later or use the latest message in your inbox.'
    case 'user_already_exists':
      return 'Try signing in or resetting your password.'
    case 'PGRST205':
    case '42P01':
      return 'Profile storage is not ready yet. Try again later.'
  }
  if (error?.status === 429) return 'Too many attempts. Wait before trying again.'
  if (/^error sending .+ email$/i.test(error?.message ?? ''))
    return 'We couldn’t send an email to that address. This development version can only email its owner’s address.'
  if (
    error instanceof TypeError ||
    /network request failed|failed to fetch/i.test(error?.message ?? '')
  )
    return 'Check your internet connection and try again.'
  return 'We couldn’t complete that request. Please try again.'
}

// Only exchange a PKCE code from this build's exact return URL. Supabase
// derives the type of the flow from the verifier stored on this device.
export function emailCallback(url: string | null, expected: string) {
  if (!url || url.split(/[?#]/, 1)[0] !== expected) return null
  try {
    const { searchParams, hash } = new URL(url)
    const codes = searchParams.getAll('code')
    if (
      hash ||
      searchParams.has('error') ||
      codes.length !== 1 ||
      !/^[a-zA-Z0-9_-]{1,512}$/.test(codes[0])
    )
      return { error: true } as const
    return { code: codes[0] } as const
  } catch {
    return { error: true } as const
  }
}
