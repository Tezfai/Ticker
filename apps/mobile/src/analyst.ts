export type Citation = {
  id: string
  label: string
  source: string
  asOf: string
  url?: string
}

export type CalculationCard = {
  label: string
  value: string
  detail: string
  citationId: string
}

export type GroundedClaim = {
  type: 'fact' | 'forecast'
  text: string
  citationIds: string[]
  assumptions?: string[]
}

export type ResearchTurn = {
  question: string
  summary: string
}

export type ResearchResponse = {
  runId: string
  asOf: string
  engine: 'gemini' | 'openai' | 'deterministic'
  model: string
  cached: boolean
  latencyMs: number
  sourceSetHash: string
  subject: { kind: 'stock' | 'coin' | 'event' | 'market'; id: string; label: string }
  summary: string
  claims: GroundedClaim[]
  calculations: CalculationCard[]
  citations: Citation[]
  uncertainties: string[]
}

export type FactCheckVerdict =
  'supported' | 'contradicted' | 'mixed' | 'forecast' | 'not_verifiable'

export type FactCheckResponse = {
  runId: string
  asOf: string
  engine: 'gemini' | 'openai' | 'deterministic'
  model: string
  cached: boolean
  latencyMs: number
  sourceSetHash: string
  verdict: FactCheckVerdict
  explanation: string
  evidence: CalculationCard[]
  citations: Citation[]
}

export type CommunityPoint = {
  point: string
  authors: string[]
  citationIds: string[]
}

export type ContestedClaim = {
  claim: string
  status: string
  authors: string[]
  citationIds: string[]
}

export type CommunitySummaryResponse = {
  runId: string
  asOf: string
  engine: 'gemini' | 'openai' | 'deterministic'
  model: string
  cached: boolean
  latencyMs: number
  sourceSetHash: string
  subject: ResearchResponse['subject']
  commentCount: number
  participantCount: number
  overview: string
  bullishCase: CommunityPoint[]
  bearishCase: CommunityPoint[]
  contestedClaims: ContestedClaim[]
  unansweredQuestions: string[]
  citations: Citation[]
  disclaimer: string
}

export type ThesisVerdict = 'supports' | 'weakens' | 'mixed' | 'unresolved'
export type InvalidationStatus = 'intact' | 'watch_closely' | 'triggered_risk'

export type ThesisSignal = {
  stance: 'supports' | 'weakens' | 'neutral'
  text: string
  isNew: boolean
  citationIds: string[]
}

export type ThesisCheckResponse = {
  runId: string
  asOf: string
  engine: 'gemini' | 'openai' | 'deterministic'
  model: string
  cached: boolean
  latencyMs: number
  sourceSetHash: string
  verdict: ThesisVerdict
  invalidationStatus: InvalidationStatus
  summary: string
  signals: ThesisSignal[]
  calculations: CalculationCard[]
  citations: Citation[]
  watchNext: string[]
}

export const verdictLabels: Record<FactCheckVerdict, string> = {
  supported: 'Supported',
  contradicted: 'Contradicted',
  mixed: 'Mixed',
  forecast: 'Forecast',
  not_verifiable: 'Not verifiable',
}

export const thesisVerdictLabels: Record<ThesisVerdict, string> = {
  supports: 'Supports thesis',
  weakens: 'Weakens thesis',
  mixed: 'Mixed evidence',
  unresolved: 'Unresolved',
}

export const invalidationStatusLabels: Record<InvalidationStatus, string> = {
  intact: 'Invalidation intact',
  watch_closely: 'Watch invalidation',
  triggered_risk: 'Invalidation risk',
}

export const engineLabels: Record<'gemini' | 'openai' | 'deterministic', string> = {
  gemini: 'Gemini Flash',
  openai: 'OpenAI Fast',
  deterministic: 'Instant Evidence',
}

const safeHref = (url: unknown): url is string =>
  typeof url === 'string' && /^https:\/\/[^\s]+$/.test(url)

const validEngines = ['gemini', 'openai', 'deterministic'] as const

function sanitizeCitations(raw: unknown): Citation[] {
  if (!Array.isArray(raw)) return []
  return raw.flatMap((item) => {
    const c = item as Citation
    if (
      !c ||
      typeof c.id !== 'string' ||
      typeof c.label !== 'string' ||
      typeof c.source !== 'string' ||
      typeof c.asOf !== 'string'
    )
      return []
    return [
      {
        id: c.id,
        label: c.label,
        source: c.source,
        asOf: c.asOf,
        ...(safeHref(c.url) ? { url: c.url } : {}),
      },
    ]
  })
}

function sanitizeCalculations(raw: unknown): CalculationCard[] {
  if (!Array.isArray(raw)) return []
  return raw.flatMap((item) => {
    const c = item as CalculationCard
    if (
      !c ||
      typeof c.label !== 'string' ||
      typeof c.value !== 'string' ||
      typeof c.detail !== 'string' ||
      typeof c.citationId !== 'string'
    )
      return []
    return [{ label: c.label, value: c.value, detail: c.detail, citationId: c.citationId }]
  })
}

export function parseResearchResponse(raw: unknown): ResearchResponse {
  const r = raw as ResearchResponse
  if (
    !r ||
    typeof r.runId !== 'string' ||
    typeof r.summary !== 'string' ||
    !validEngines.includes(r.engine) ||
    typeof r.model !== 'string' ||
    typeof r.latencyMs !== 'number'
  )
    throw new Error('Invalid research response')
  const citations = sanitizeCitations(r.citations)
  const validIds = new Set(citations.map((c) => c.id))
  const claims: GroundedClaim[] = Array.isArray(r.claims)
    ? r.claims.flatMap((item) => {
        const c = item as GroundedClaim
        if (!c || (c.type !== 'fact' && c.type !== 'forecast') || typeof c.text !== 'string')
          return []
        const citationIds = Array.isArray(c.citationIds)
          ? c.citationIds.filter((id): id is string => typeof id === 'string' && validIds.has(id))
          : []
        if (c.type === 'fact' && !citationIds.length) return []
        return [
          {
            type: c.type,
            text: c.text,
            citationIds,
            ...(Array.isArray(c.assumptions)
              ? { assumptions: c.assumptions.filter((a): a is string => typeof a === 'string') }
              : {}),
          },
        ]
      })
    : []
  return {
    ...r,
    cached: Boolean(r.cached),
    citations,
    calculations: sanitizeCalculations(r.calculations),
    claims,
    uncertainties: Array.isArray(r.uncertainties)
      ? r.uncertainties.filter((u): u is string => typeof u === 'string')
      : [],
  }
}

export function parseFactCheckResponse(raw: unknown): FactCheckResponse {
  const r = raw as FactCheckResponse
  if (
    !r ||
    typeof r.runId !== 'string' ||
    !['supported', 'contradicted', 'mixed', 'forecast', 'not_verifiable'].includes(r.verdict) ||
    typeof r.explanation !== 'string' ||
    !validEngines.includes(r.engine)
  )
    throw new Error('Invalid fact-check response')
  return {
    ...r,
    cached: Boolean(r.cached),
    citations: sanitizeCitations(r.citations),
    evidence: sanitizeCalculations(r.evidence),
  }
}

export function parseCommunitySummary(raw: unknown): CommunitySummaryResponse {
  const r = raw as CommunitySummaryResponse
  if (
    !r ||
    typeof r.runId !== 'string' ||
    typeof r.overview !== 'string' ||
    !validEngines.includes(r.engine) ||
    typeof r.model !== 'string'
  )
    throw new Error('Invalid community summary')
  const citations = sanitizeCitations(r.citations)
  const validIds = new Set(citations.map((c) => c.id))
  const cleanPoints = (arr: unknown): CommunityPoint[] =>
    Array.isArray(arr)
      ? arr.flatMap((item) => {
          const p = item as CommunityPoint
          if (!p || typeof p.point !== 'string') return []
          return [
            {
              point: p.point,
              authors: Array.isArray(p.authors)
                ? p.authors.filter((a): a is string => typeof a === 'string')
                : [],
              citationIds: Array.isArray(p.citationIds)
                ? p.citationIds.filter(
                    (id): id is string => typeof id === 'string' && validIds.has(id),
                  )
                : [],
            },
          ]
        })
      : []
  const contestedClaims: ContestedClaim[] = Array.isArray(r.contestedClaims)
    ? r.contestedClaims.flatMap((item) => {
        const c = item as ContestedClaim
        if (!c || typeof c.claim !== 'string' || typeof c.status !== 'string') return []
        return [
          {
            claim: c.claim,
            status: c.status,
            authors: Array.isArray(c.authors)
              ? c.authors.filter((a): a is string => typeof a === 'string')
              : [],
            citationIds: Array.isArray(c.citationIds)
              ? c.citationIds.filter(
                  (id): id is string => typeof id === 'string' && validIds.has(id),
                )
              : [],
          },
        ]
      })
    : []
  return {
    ...r,
    cached: Boolean(r.cached),
    commentCount: Number.isFinite(r.commentCount) ? r.commentCount : 0,
    participantCount: Number.isFinite(r.participantCount) ? r.participantCount : 0,
    bullishCase: cleanPoints(r.bullishCase),
    bearishCase: cleanPoints(r.bearishCase),
    contestedClaims,
    unansweredQuestions: Array.isArray(r.unansweredQuestions)
      ? r.unansweredQuestions.filter((q): q is string => typeof q === 'string')
      : [],
    citations,
    disclaimer:
      typeof r.disclaimer === 'string'
        ? r.disclaimer
        : 'Summary of member posts — not verified consensus or investment advice.',
  }
}

export function parseThesisCheck(raw: unknown): ThesisCheckResponse {
  const r = raw as ThesisCheckResponse
  if (
    !r ||
    typeof r.runId !== 'string' ||
    !['supports', 'weakens', 'mixed', 'unresolved'].includes(r.verdict) ||
    !['intact', 'watch_closely', 'triggered_risk'].includes(r.invalidationStatus) ||
    typeof r.summary !== 'string' ||
    !validEngines.includes(r.engine)
  )
    throw new Error('Invalid thesis check response')
  const citations = sanitizeCitations(r.citations)
  const validIds = new Set(citations.map((c) => c.id))
  const signals: ThesisSignal[] = Array.isArray(r.signals)
    ? r.signals.flatMap((item) => {
        const sig = item as ThesisSignal
        if (
          !sig ||
          !['supports', 'weakens', 'neutral'].includes(sig.stance) ||
          typeof sig.text !== 'string'
        )
          return []
        const citationIds = Array.isArray(sig.citationIds)
          ? sig.citationIds.filter((id): id is string => typeof id === 'string' && validIds.has(id))
          : []
        if (!citationIds.length) return []
        return [{ stance: sig.stance, text: sig.text, isNew: Boolean(sig.isNew), citationIds }]
      })
    : []
  return {
    ...r,
    cached: Boolean(r.cached),
    signals,
    calculations: sanitizeCalculations(r.calculations),
    citations,
    watchNext: Array.isArray(r.watchNext)
      ? r.watchNext.filter((w): w is string => typeof w === 'string')
      : [],
  }
}

export async function runResearchQuery(
  origin: string | undefined,
  body: {
    question: string
    symbol?: string
    assetId?: string
    eventId?: string
    history?: ResearchTurn[]
  },
  signal?: AbortSignal,
): Promise<ResearchResponse> {
  if (!origin) throw new Error('Missing API address')
  const response = await fetch(`${origin}/v1/ai/research`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
    cache: 'no-store',
  })
  if (!response.ok) throw new Error(`Analyst responded ${response.status}`)
  return parseResearchResponse(await response.json())
}

export async function runFactCheck(
  origin: string | undefined,
  body: { claim: string; symbol?: string; assetId?: string; eventId?: string },
  signal?: AbortSignal,
): Promise<FactCheckResponse> {
  if (!origin) throw new Error('Missing API address')
  const response = await fetch(`${origin}/v1/claims/fact-check`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
    cache: 'no-store',
  })
  if (!response.ok) throw new Error(`Fact check responded ${response.status}`)
  return parseFactCheckResponse(await response.json())
}

export async function runCommunitySummary(
  origin: string | undefined,
  body: {
    symbol?: string
    assetId?: string
    eventId?: string
    comments: {
      id: number
      username: string
      body: string
      disclosure?: 'long' | 'short' | 'none' | 'undisclosed'
      ups?: number
      downs?: number
    }[]
  },
  signal?: AbortSignal,
): Promise<CommunitySummaryResponse> {
  if (!origin) throw new Error('Missing API address')
  const response = await fetch(`${origin}/v1/ai/community-summary`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
    cache: 'no-store',
  })
  if (!response.ok) throw new Error(`Community summary responded ${response.status}`)
  return parseCommunitySummary(await response.json())
}

export async function runThesisCheck(
  origin: string | undefined,
  body: {
    assetKind: 'coin' | 'USD' | 'CAD' | 'FX'
    assetId: string
    symbol: string
    direction: 'bullish' | 'bearish' | 'neutral'
    summary: string
    invalidation: string
    catalysts?: string
    entryPrice: number
    targetPrice?: number | null
    createdAt: string
  },
  signal?: AbortSignal,
): Promise<ThesisCheckResponse> {
  if (!origin) throw new Error('Missing API address')
  const response = await fetch(`${origin}/v1/ai/thesis-check`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
    cache: 'no-store',
  })
  if (!response.ok) throw new Error(`Thesis check responded ${response.status}`)
  return parseThesisCheck(await response.json())
}

export function topicContext(topic: string): {
  symbol?: string
  assetId?: string
  eventId?: string
} {
  if (topic.startsWith('stock:')) return { symbol: topic.slice(6) }
  if (topic.startsWith('coin:')) return { assetId: topic.slice(5) }
  if (topic.startsWith('event:')) return { eventId: topic.slice(6) }
  return {}
}
