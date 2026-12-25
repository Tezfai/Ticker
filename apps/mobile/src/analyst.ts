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

export const verdictLabels: Record<FactCheckVerdict, string> = {
  supported: 'Supported',
  contradicted: 'Contradicted',
  mixed: 'Mixed',
  forecast: 'Forecast',
  not_verifiable: 'Not verifiable',
}

export const engineLabels: Record<'gemini' | 'openai' | 'deterministic', string> = {
  gemini: 'Gemini Flash',
  openai: 'OpenAI Fast',
  deterministic: 'Instant Evidence',
}

const safeHref = (url: unknown): url is string =>
  typeof url === 'string' && /^https:\/\/[^\s]+$/.test(url)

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
    !['gemini', 'openai', 'deterministic'].includes(r.engine) ||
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
    !['gemini', 'openai', 'deterministic'].includes(r.engine)
  )
    throw new Error('Invalid fact-check response')
  return {
    ...r,
    cached: Boolean(r.cached),
    citations: sanitizeCitations(r.citations),
    evidence: sanitizeCalculations(r.evidence),
  }
}

export async function runResearchQuery(
  origin: string | undefined,
  body: { question: string; symbol?: string; assetId?: string; eventId?: string },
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
