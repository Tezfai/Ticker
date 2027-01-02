import { type Disclosure, disclosureOptions } from './community'
import { assets } from './crypto'
import { catalog, type Market } from './market'
import { typedNumber } from './typed'

export type ThesisAssetKind = 'coin' | Market
export type ThesisDirection = 'bullish' | 'bearish' | 'neutral'
export type ThesisHorizon = '7d' | '30d' | '90d' | '1y'
export type ThesisOutcome = 'hit' | 'missed' | 'invalidated'

export type ThesisVersion = {
  version: number
  createdAt: string
  summary: string
  catalysts: string
  invalidation: string
  targetPrice: number | null
  note: string
}

export type ThesisResolution = {
  resolvedAt: string
  exitPrice: number
  exitAt: string
  returnPct: number
  outcome: ThesisOutcome
  reason: string
}

export type Thesis = {
  id: string
  assetKind: ThesisAssetKind
  assetId: string
  symbol: string
  currency: 'USD' | 'CAD'
  direction: ThesisDirection
  horizon: ThesisHorizon
  disclosure: Disclosure
  createdAt: string
  resolveAt: string
  entryPrice: number
  entryAt: string
  entrySource: string
  versions: ThesisVersion[]
  hidden: boolean
  resolution: ThesisResolution | null
}

export type ThesisDraft = {
  assetKind: ThesisAssetKind
  assetId: string
  symbol: string
  currency: 'USD' | 'CAD'
  direction: ThesisDirection
  horizon: ThesisHorizon
  disclosure: Disclosure
  summary: string
  catalysts?: string
  invalidation: string
  targetPrice?: number | null
  entryPrice: number
  entryAt: string
  entrySource: string
}

export const maxTheses = 60
export const maxVersions = 10
export const thesisDirections: readonly ThesisDirection[] = ['bullish', 'bearish', 'neutral']
export const thesisHorizons: readonly ThesisHorizon[] = ['7d', '30d', '90d', '1y']

export const directionLabels: Record<ThesisDirection, string> = {
  bullish: 'Bullish',
  bearish: 'Bearish',
  neutral: 'Neutral',
}

export const horizonDays: Record<ThesisHorizon, number> = {
  '7d': 7,
  '30d': 30,
  '90d': 90,
  '1y': 365,
}

export const horizonLabels: Record<ThesisHorizon, string> = {
  '7d': '7 days',
  '30d': '30 days',
  '90d': '90 days',
  '1y': '1 year',
}

export const outcomeLabels: Record<ThesisOutcome, string> = {
  hit: 'Hit',
  missed: 'Missed',
  invalidated: 'Invalidated',
}

const dayMs = 86_400_000
const neutralBandPct = 0.8
const targetNeutralBandPct = 5

const positive = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0

export function validThesisAsset(kind: ThesisAssetKind, id: string): boolean {
  if (kind === 'coin') return Object.hasOwn(assets, id)
  if (kind === 'USD' || kind === 'CAD' || kind === 'FX') return Object.hasOwn(catalog[kind], id)
  return false
}

export function parseTargetPrice(raw: string): number | null | 'invalid' {
  const trimmed = typedNumber(raw)
  if (!trimmed) return null
  if (!/^\d+(?:\.\d{1,6})?$/.test(trimmed)) return 'invalid'
  const num = Number(trimmed)
  return positive(num) ? num : 'invalid'
}

export function validateThesisInput(input: {
  summary: string
  invalidation: string
  catalysts?: string
  targetPrice?: number | null
  entryPrice?: number | null
}): string | null {
  if (!positive(input.entryPrice)) return 'A fresh current price is required to anchor a thesis.'
  const summary = input.summary.trim()
  if (summary.length < 10) return 'Summary must be at least 10 characters.'
  if (summary.length > 500) return 'Summary must be 500 characters or fewer.'
  const invalidation = input.invalidation.trim()
  if (invalidation.length < 5) return 'Add an invalidation condition (at least 5 characters).'
  if (invalidation.length > 300) return 'Invalidation condition must be 300 characters or fewer.'
  if ((input.catalysts ?? '').trim().length > 300)
    return 'Catalysts must be 300 characters or fewer.'
  if (input.targetPrice !== undefined && input.targetPrice !== null && !positive(input.targetPrice))
    return 'Target price must be a positive number.'
  return null
}

export function createThesis(draft: ThesisDraft, id: string, now: number): Thesis {
  if (!validThesisAsset(draft.assetKind, draft.assetId)) throw new Error('Unknown asset')
  const issue = validateThesisInput(draft)
  if (issue) throw new Error(issue)
  const createdAt = new Date(now).toISOString()
  const resolveAt = new Date(now + horizonDays[draft.horizon] * dayMs).toISOString()
  const v1: ThesisVersion = {
    version: 1,
    createdAt,
    summary: draft.summary.trim(),
    catalysts: (draft.catalysts ?? '').trim(),
    invalidation: draft.invalidation.trim(),
    targetPrice: draft.targetPrice ?? null,
    note: '',
  }
  return {
    id,
    assetKind: draft.assetKind,
    assetId: draft.assetId,
    symbol: draft.symbol,
    currency: draft.currency,
    direction: draft.direction,
    horizon: draft.horizon,
    disclosure: draft.disclosure,
    createdAt,
    resolveAt,
    entryPrice: draft.entryPrice,
    entryAt: draft.entryAt,
    entrySource: draft.entrySource,
    versions: [v1],
    hidden: false,
    resolution: null,
  }
}

/**
 * Appends an immutable new version to an active thesis. Prior versions are never modified.
 */
export function appendRevision(
  thesis: Thesis,
  update: {
    summary: string
    catalysts?: string
    invalidation: string
    targetPrice?: number | null
    note: string
  },
  now: number,
): Thesis {
  if (thesis.resolution) throw new Error('Resolved theses cannot be revised.')
  if (thesis.versions.length >= maxVersions) throw new Error('Maximum revision limit reached.')
  const issue = validateThesisInput({ ...update, entryPrice: thesis.entryPrice })
  if (issue) throw new Error(issue)
  const note = update.note.trim()
  if (note.length < 3)
    return (() => {
      throw new Error('Explain what changed in at least 3 characters.')
    })()
  if (note.length > 200) throw new Error('Revision note must be 200 characters or fewer.')
  const next: ThesisVersion = {
    version: thesis.versions.length + 1,
    createdAt: new Date(now).toISOString(),
    summary: update.summary.trim(),
    catalysts: (update.catalysts ?? '').trim(),
    invalidation: update.invalidation.trim(),
    targetPrice: update.targetPrice ?? null,
    note,
  }
  return {
    ...thesis,
    versions: [...thesis.versions, next],
  }
}

export function latestVersion(thesis: Thesis): ThesisVersion {
  return thesis.versions[thesis.versions.length - 1]
}

export function unrealizedReturnPct(thesis: Thesis, currentPrice: number | null | undefined) {
  if (!positive(currentPrice) || !positive(thesis.entryPrice)) return null
  return ((currentPrice - thesis.entryPrice) / thesis.entryPrice) * 100
}

export function canResolve(thesis: Thesis, now: number) {
  return thesis.resolution === null && now >= Date.parse(thesis.resolveAt)
}

export function daysRemaining(thesis: Thesis, now: number) {
  const diff = Date.parse(thesis.resolveAt) - now
  if (diff <= 0) return 0
  return Math.ceil(diff / dayMs)
}

/**
 * Deterministically resolves a thesis once its horizon has elapsed using the latest
 * verified price on or after resolveAt. Never fabricates an outcome without a price.
 */
export function resolveThesis(
  thesis: Thesis,
  exitPrice: number,
  exitAt: string,
  now: number,
): Thesis {
  if (thesis.resolution) throw new Error('Thesis is already resolved.')
  if (!canResolve(thesis, now)) throw new Error('Thesis horizon has not elapsed yet.')
  if (!positive(exitPrice) || !Number.isFinite(Date.parse(exitAt)))
    throw new Error('A valid exit price and timestamp are required.')

  const returnPct = ((exitPrice - thesis.entryPrice) / thesis.entryPrice) * 100
  const latest = latestVersion(thesis)
  let outcome: ThesisOutcome
  let reason: string

  if (latest.targetPrice !== null) {
    if (thesis.direction === 'bullish') {
      outcome = exitPrice >= latest.targetPrice ? 'hit' : 'missed'
      reason =
        outcome === 'hit'
          ? `Reached bullish target (${latest.targetPrice}).`
          : `Finished below bullish target (${latest.targetPrice}).`
    } else if (thesis.direction === 'bearish') {
      outcome = exitPrice <= latest.targetPrice ? 'hit' : 'missed'
      reason =
        outcome === 'hit'
          ? `Reached bearish target (${latest.targetPrice}).`
          : `Finished above bearish target (${latest.targetPrice}).`
    } else {
      outcome = Math.abs(returnPct) <= targetNeutralBandPct ? 'hit' : 'missed'
      reason =
        outcome === 'hit'
          ? `Stayed within ±${targetNeutralBandPct}% neutral range.`
          : `Moved outside ±${targetNeutralBandPct}% neutral range.`
    }
  } else if (thesis.direction === 'bullish') {
    outcome = returnPct > neutralBandPct ? 'hit' : 'missed'
    reason =
      outcome === 'hit'
        ? `Gained more than +${neutralBandPct}% over ${thesis.horizon}.`
        : `Did not exceed +${neutralBandPct}% bullish threshold.`
  } else if (thesis.direction === 'bearish') {
    outcome = returnPct < -neutralBandPct ? 'hit' : 'missed'
    reason =
      outcome === 'hit'
        ? `Declined more than −${neutralBandPct}% over ${thesis.horizon}.`
        : `Did not decline beyond −${neutralBandPct}% bearish threshold.`
  } else {
    outcome = Math.abs(returnPct) <= neutralBandPct ? 'hit' : 'missed'
    reason =
      outcome === 'hit'
        ? `Finished inside ±${neutralBandPct}% neutral band.`
        : `Moved outside ±${neutralBandPct}% neutral band.`
  }

  return {
    ...thesis,
    resolution: {
      resolvedAt: new Date(now).toISOString(),
      exitPrice,
      exitAt,
      returnPct,
      outcome,
      reason,
    },
  }
}

export function invalidateThesis(
  thesis: Thesis,
  exitPrice: number,
  exitAt: string,
  reason: string,
  now: number,
): Thesis {
  if (thesis.resolution) throw new Error('Thesis is already resolved.')
  if (!positive(exitPrice) || !Number.isFinite(Date.parse(exitAt)))
    throw new Error('A valid current price is required to record invalidation.')
  const cleaned = reason.trim()
  if (cleaned.length < 3 || cleaned.length > 200)
    throw new Error('Provide an invalidation reason (3–200 characters).')
  const returnPct = ((exitPrice - thesis.entryPrice) / thesis.entryPrice) * 100
  return {
    ...thesis,
    resolution: {
      resolvedAt: new Date(now).toISOString(),
      exitPrice,
      exitAt,
      returnPct,
      outcome: 'invalidated',
      reason: cleaned,
    },
  }
}

/**
 * Computes aggregate accountability metrics across ALL recorded theses,
 * including hidden ones, so failed predictions never silently disappear.
 */
export function thesisStats(list: Thesis[]) {
  let active = 0
  let hits = 0
  let misses = 0
  let invalidated = 0
  let hidden = 0
  let sumReturn = 0
  let resolved = 0
  for (const t of list) {
    if (t.hidden) hidden++
    if (!t.resolution) {
      active++
    } else {
      resolved++
      sumReturn += t.resolution.returnPct
      if (t.resolution.outcome === 'hit') hits++
      else if (t.resolution.outcome === 'missed') misses++
      else invalidated++
    }
  }
  return {
    total: list.length,
    active,
    resolved,
    hits,
    misses,
    invalidated,
    hidden,
    hitRatePct: resolved > 0 ? (hits / resolved) * 100 : null,
    avgReturnPct: resolved > 0 ? sumReturn / resolved : null,
  }
}

export function decodeTheses(raw: string | null): Thesis[] {
  if (raw === null) return []
  const parsed = JSON.parse(raw)
  if (!Array.isArray(parsed) || parsed.length > maxTheses) throw new Error('Invalid theses store')
  return parsed.map((item: unknown) => {
    const t = item as Thesis
    if (
      !t ||
      typeof t !== 'object' ||
      typeof t.id !== 'string' ||
      !t.id ||
      !validThesisAsset(t.assetKind, t.assetId) ||
      !thesisDirections.includes(t.direction) ||
      !thesisHorizons.includes(t.horizon) ||
      !disclosureOptions.includes(t.disclosure) ||
      !['USD', 'CAD'].includes(t.currency) ||
      !positive(t.entryPrice) ||
      !Number.isFinite(Date.parse(t.createdAt)) ||
      !Number.isFinite(Date.parse(t.resolveAt)) ||
      !Number.isFinite(Date.parse(t.entryAt)) ||
      typeof t.entrySource !== 'string' ||
      typeof t.symbol !== 'string' ||
      typeof t.hidden !== 'boolean' ||
      !Array.isArray(t.versions) ||
      t.versions.length < 1 ||
      t.versions.length > maxVersions
    )
      throw new Error('Invalid thesis record')
    for (let i = 0; i < t.versions.length; i++) {
      const v = t.versions[i]
      if (
        !v ||
        v.version !== i + 1 ||
        typeof v.summary !== 'string' ||
        typeof v.invalidation !== 'string' ||
        typeof v.catalysts !== 'string' ||
        typeof v.note !== 'string' ||
        !Number.isFinite(Date.parse(v.createdAt)) ||
        (v.targetPrice !== null && !positive(v.targetPrice))
      )
        throw new Error('Invalid thesis version')
    }
    if (t.resolution !== null) {
      const r = t.resolution
      if (
        !r ||
        !positive(r.exitPrice) ||
        !Number.isFinite(Date.parse(r.resolvedAt)) ||
        !Number.isFinite(Date.parse(r.exitAt)) ||
        typeof r.returnPct !== 'number' ||
        !Number.isFinite(r.returnPct) ||
        !['hit', 'missed', 'invalidated'].includes(r.outcome) ||
        typeof r.reason !== 'string'
      )
        throw new Error('Invalid thesis resolution')
    }
    return t
  })
}
