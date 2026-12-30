import * as WebBrowser from 'expo-web-browser'
import ArrowUpRight from 'lucide-react-native/icons/arrow-up-right'
import ShieldCheck from 'lucide-react-native/icons/shield-check'
import Sparkles from 'lucide-react-native/icons/sparkles'
import { useRef, useState } from 'react'
import { ActivityIndicator, Pressable, Text, View } from 'react-native'
import {
  type Citation,
  type CommunitySummaryResponse,
  engineLabels,
  type FactCheckResponse,
  type FactCheckVerdict,
  type InvalidationStatus,
  invalidationStatusLabels,
  type ResearchResponse,
  type ResearchTurn,
  runFactCheck,
  runResearchQuery,
  type ThesisCheckResponse,
  type ThesisVerdict,
  thesisVerdictLabels,
  verdictLabels,
} from './analyst'
import { apiOrigin } from './api'
import { type Asset, assets } from './crypto'
import { trackUsage } from './metrics-ui'
import { Button, Field, Heading, Link, Notice, Screen, s, useColors } from './ui'

function verdictTone(verdict: FactCheckVerdict, c: ReturnType<typeof useColors>) {
  if (verdict === 'supported') return c.gain
  if (verdict === 'contradicted') return c.loss
  if (verdict === 'mixed') return c.accent
  return c.muted
}

function thesisTone(verdict: ThesisVerdict, c: ReturnType<typeof useColors>) {
  if (verdict === 'supports') return c.gain
  if (verdict === 'weakens') return c.loss
  if (verdict === 'mixed') return c.accent
  return c.muted
}

function invalidationTone(status: InvalidationStatus, c: ReturnType<typeof useColors>) {
  if (status === 'triggered_risk') return c.loss
  if (status === 'watch_closely') return c.accent
  return c.gain
}

function openExternal(url: string) {
  trackUsage('citationsOpened')
  void WebBrowser.openBrowserAsync(url).catch(() => {})
}

function CitationList({ citations }: { citations: Citation[] }) {
  const c = useColors()
  if (!citations.length) return null
  return (
    <View style={{ gap: 6, paddingTop: 10, borderTopWidth: 1, borderColor: c.line }}>
      <Text style={[s.small, { color: c.muted, fontWeight: '600' }]}>Sources & citations</Text>
      {citations.map((cite) => {
        const href = cite.url
        return href ? (
          <Pressable
            key={cite.id}
            accessibilityRole="link"
            onPress={() => openExternal(href)}
            style={[s.row, { alignItems: 'flex-start', gap: 6, paddingVertical: 3 }]}
          >
            <Text style={{ fontSize: 12, fontWeight: '700', color: c.accent }}>[{cite.id}]</Text>
            <Text style={[s.small, { color: c.ink, flex: 1 }]}>
              {cite.label} · <Text style={{ color: c.muted }}>{cite.source}</Text>
            </Text>
            <ArrowUpRight size={14} color={c.accent} style={{ marginTop: 3 }} />
          </Pressable>
        ) : (
          <View
            key={cite.id}
            style={[s.row, { alignItems: 'flex-start', gap: 6, paddingVertical: 2 }]}
          >
            <Text style={{ fontSize: 12, fontWeight: '700', color: c.muted }}>[{cite.id}]</Text>
            <Text style={[s.small, { color: c.muted, flex: 1 }]}>
              {cite.label} · {cite.source}
            </Text>
          </View>
        )
      })}
    </View>
  )
}

function ResearchResultBlock({ research }: { research: ResearchResponse }) {
  const c = useColors()
  return (
    <View style={{ gap: 12 }}>
      <View style={[s.row, { justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }]}>
        <Text style={{ fontSize: 12, fontWeight: '600', color: c.accent }}>
          {engineLabels[research.engine]} · {research.latencyMs} ms
          {research.cached ? ' · Cached' : ''}
        </Text>
        <Text style={{ fontSize: 11.5, color: c.muted, fontVariant: ['tabular-nums'] }}>
          {research.subject.label} · {research.model}
        </Text>
      </View>

      <Text style={[s.body, { color: c.ink }]}>{research.summary}</Text>

      {research.calculations.length > 0 ? (
        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            justifyContent: 'space-between',
            rowGap: 8,
          }}
        >
          {research.calculations.map((calc) => (
            <View
              key={`${calc.label}-${calc.citationId}`}
              style={{
                width: '48.4%',
                backgroundColor: c.bg,
                borderColor: c.line,
                borderWidth: 1,
                borderRadius: 12,
                padding: 10,
                gap: 3,
              }}
            >
              <Text numberOfLines={1} style={{ fontSize: 11.5, color: c.muted }}>
                {calc.label} [{calc.citationId}]
              </Text>
              <Text
                style={{
                  fontSize: 16,
                  fontWeight: '700',
                  color: c.ink,
                  fontVariant: ['tabular-nums'],
                }}
              >
                {calc.value}
              </Text>
              <Text numberOfLines={1} style={{ fontSize: 11, color: c.muted }}>
                {calc.detail}
              </Text>
            </View>
          ))}
        </View>
      ) : null}

      {research.claims.length > 0 ? (
        <View style={{ gap: 8 }}>
          {research.claims.map((claim) => (
            <View
              key={`${claim.type}-${claim.text}`}
              style={{ gap: 4, paddingTop: 6, borderTopWidth: 1, borderColor: c.line }}
            >
              <View style={[s.row, { gap: 6, flexWrap: 'wrap' }]}>
                <View
                  style={{
                    paddingHorizontal: 7,
                    paddingVertical: 2,
                    borderRadius: 6,
                    borderWidth: 1,
                    borderColor: c.line,
                    backgroundColor: c.bg,
                  }}
                >
                  <Text
                    style={{
                      fontSize: 10.5,
                      fontWeight: '700',
                      color: claim.type === 'fact' ? c.gain : c.muted,
                    }}
                  >
                    {claim.type === 'fact' ? 'FACT' : 'FORECAST'}
                  </Text>
                </View>
                {claim.citationIds.length > 0 ? (
                  <Text style={{ fontSize: 11.5, fontWeight: '600', color: c.accent }}>
                    {claim.citationIds.map((id) => `[${id}]`).join(' ')}
                  </Text>
                ) : null}
              </View>
              <Text style={[s.small, { color: c.ink }]}>{claim.text}</Text>
              {claim.assumptions?.length ? (
                <Text style={[s.small, { color: c.muted }]}>
                  Assumptions: {claim.assumptions.join('; ')}
                </Text>
              ) : null}
            </View>
          ))}
        </View>
      ) : null}

      <CitationList citations={research.citations} />

      {research.uncertainties.length > 0 ? (
        <View style={{ gap: 4 }}>
          {research.uncertainties.map((u) => (
            <Text key={u} style={{ fontSize: 12, color: c.muted, lineHeight: 17 }}>
              Note: {u}
            </Text>
          ))}
        </View>
      ) : null}
    </View>
  )
}

export function AnalystPanel({
  label,
  symbol,
  assetId,
  eventId,
  prompts,
}: {
  label: string
  symbol?: string
  assetId?: string
  eventId?: string
  prompts?: string[]
}) {
  const c = useColors()
  const [mode, setMode] = useState<'ask' | 'check'>('ask')
  const [text, setText] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [research, setResearch] = useState<ResearchResponse | null>(null)
  const [history, setHistory] = useState<ResearchTurn[]>([])
  const [check, setCheck] = useState<FactCheckResponse | null>(null)
  const abortRef = useRef<AbortController | null>(null)

  const quickPrompts =
    prompts ??
    (eventId
      ? [`Explain ${label} and its key disclosures`, `What was the price reaction for ${label}?`]
      : symbol
        ? [
            `Summarize ${label} latest SEC financials and margins`,
            `What are ${label}'s most recent SEC filings?`,
            `How is ${label} valued on trailing earnings and cash flow?`,
          ]
        : [
            `Summarize ${label}'s 7-day trend and 24h performance`,
            `What are the latest headlines mentioning ${label}?`,
          ])

  async function submit(override?: string) {
    const query = (override ?? text).trim()
    if (query.length < 4 || loading) return
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    const timer = setTimeout(() => controller.abort(), 20_000)
    setLoading(true)
    setError('')
    try {
      if (mode === 'ask') {
        const res = await runResearchQuery(
          apiOrigin(),
          { question: query, symbol, assetId, eventId, history: history.slice(-2) },
          controller.signal,
        )
        trackUsage('researchQueries')
        setResearch(res)
        setHistory((prev) => [...prev.slice(-1), { question: query, summary: res.summary }])
        setCheck(null)
      } else {
        const res = await runFactCheck(
          apiOrigin(),
          { claim: query, symbol, assetId, eventId },
          controller.signal,
        )
        trackUsage('factChecks')
        setCheck(res)
        setResearch(null)
      }
    } catch {
      setError('Analyst is unavailable right now. Check that the local API is running and retry.')
    } finally {
      clearTimeout(timer)
      setLoading(false)
    }
  }

  return (
    <View
      style={{
        backgroundColor: c.panel,
        borderColor: c.line,
        borderWidth: 1,
        borderRadius: 18,
        padding: 16,
        gap: 12,
      }}
    >
      <View style={[s.row, { justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }]}>
        <View style={[s.row, { gap: 7 }]}>
          {mode === 'ask' ? (
            <Sparkles size={18} color={c.accent} />
          ) : (
            <ShieldCheck size={18} color={c.accent} />
          )}
          <Text accessibilityRole="header" style={[s.label, { color: c.ink, fontSize: 18 }]}>
            {mode === 'ask' ? 'AI Research Analyst' : 'Claim Fact-Check'}
          </Text>
        </View>
        <View
          style={{
            flexDirection: 'row',
            backgroundColor: c.bg,
            borderColor: c.line,
            borderWidth: 1,
            borderRadius: 10,
            padding: 2,
            gap: 2,
          }}
        >
          {(
            [
              ['ask', 'Ask'],
              ['check', 'Fact-check'],
            ] as const
          ).map(([key, title]) => {
            const active = mode === key
            return (
              <Pressable
                key={key}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                onPress={() => {
                  setMode(key)
                  setError('')
                }}
                style={{
                  minHeight: 32,
                  paddingHorizontal: 11,
                  borderRadius: 8,
                  justifyContent: 'center',
                  backgroundColor: active ? c.panel : 'transparent',
                }}
              >
                <Text
                  style={{ fontSize: 12.5, fontWeight: '600', color: active ? c.ink : c.muted }}
                >
                  {title}
                </Text>
              </Pressable>
            )
          })}
        </View>
      </View>

      {mode === 'ask' ? (
        <View style={[s.row, { flexWrap: 'wrap', gap: 6 }]}>
          {quickPrompts.map((prompt) => (
            <Pressable
              key={prompt}
              accessibilityRole="button"
              disabled={loading}
              onPress={() => {
                setText(prompt)
                void submit(prompt)
              }}
              style={({ pressed }) => ({
                maxWidth: '100%',
                paddingHorizontal: 10,
                paddingVertical: 7,
                borderRadius: 10,
                borderWidth: 1,
                borderColor: c.line,
                backgroundColor: c.bg,
                opacity: loading ? 0.5 : pressed ? 0.7 : 1,
              })}
            >
              <Text style={{ fontSize: 12.5, color: c.ink, fontWeight: '500' }}>{prompt}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}

      <Field
        label={mode === 'ask' ? `Ask about ${label}` : `Paste a claim about ${label}`}
        value={text}
        editable={!loading}
        maxLength={400}
        onChangeText={setText}
        placeholder={
          mode === 'ask'
            ? `e.g. What are ${label}'s margins and latest filings?`
            : `e.g. ${label} gross margin is 46% or ${label} will double next year`
        }
      />

      <Button
        label={mode === 'ask' ? 'Analyze with evidence' : 'Verify claim'}
        disabled={text.trim().length < 4}
        busy={loading}
        onPress={() => void submit()}
      />

      {error ? <Notice message={error} /> : null}

      {research ? (
        <View style={{ paddingTop: 10, borderTopWidth: 1, borderColor: c.line }}>
          <ResearchResultBlock research={research} />
        </View>
      ) : null}

      {check ? (
        <View style={{ gap: 10, paddingTop: 10, borderTopWidth: 1, borderColor: c.line }}>
          <View style={[s.row, { justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }]}>
            <View
              style={{
                paddingHorizontal: 10,
                paddingVertical: 4,
                borderRadius: 8,
                borderWidth: 1,
                borderColor: c.line,
                backgroundColor: c.bg,
              }}
            >
              <Text
                style={{ fontSize: 13, fontWeight: '700', color: verdictTone(check.verdict, c) }}
              >
                {verdictLabels[check.verdict]}
              </Text>
            </View>
            <Text style={{ fontSize: 12, color: c.muted }}>
              {engineLabels[check.engine]} · {check.latencyMs} ms
              {check.cached ? ' · Cached' : ''}
            </Text>
          </View>
          <Text style={[s.body, { color: c.ink }]}>{check.explanation}</Text>
          <CitationList citations={check.citations} />
        </View>
      ) : null}
    </View>
  )
}

export function AnalystHub({
  pins,
  followed,
  back,
}: {
  pins: Asset[]
  followed: string[]
  back: () => void
}) {
  const c = useColors()
  const [mode, setMode] = useState<'ask' | 'check'>('ask')
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [thread, setThread] = useState<{ question: string; response: ResearchResponse }[]>([])
  const [check, setCheck] = useState<{ claim: string; response: FactCheckResponse } | null>(null)
  const abortRef = useRef<AbortController | null>(null)

  const usdFollowed = followed.filter((sym) => !sym.endsWith('.TRT') && !sym.includes('CAD'))
  const stockA = usdFollowed[0] ?? 'AAPL'
  const stockB = usdFollowed[1] ?? (stockA === 'MSFT' ? 'NVDA' : 'MSFT')
  const coinA = pins[0] ? assets[pins[0]].symbol : 'BTC'
  const coinB = pins[1] ? assets[pins[1]].symbol : coinA === 'ETH' ? 'SOL' : 'ETH'

  const starterPrompts = [
    `Compare ${stockA} vs ${stockB} revenue, margins, and trailing P/E`,
    `Summarize ${stockA} latest SEC filings and free cash flow`,
    `Compare ${coinA} vs ${coinB} 7-day trend and 24h performance`,
    `Compare NVDA vs AMD latest annual margins and growth`,
  ]

  async function submit(override?: string) {
    const query = (override ?? input).trim()
    if (query.length < 4 || loading) return
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    const timer = setTimeout(() => controller.abort(), 22_000)
    setLoading(true)
    setError('')
    try {
      if (mode === 'ask') {
        const history: ResearchTurn[] = thread.slice(-2).map((item) => ({
          question: item.question,
          summary: item.response.summary,
        }))
        const response = await runResearchQuery(
          apiOrigin(),
          { question: query, history },
          controller.signal,
        )
        trackUsage('researchQueries')
        setThread((prev) => [{ question: query, response }, ...prev.slice(0, 5)])
        setInput('')
      } else {
        const response = await runFactCheck(apiOrigin(), { claim: query }, controller.signal)
        trackUsage('factChecks')
        setCheck({ claim: query, response })
      }
    } catch {
      setError('Ticker AI is unavailable right now. Check that the local API is running.')
    } finally {
      clearTimeout(timer)
      setLoading(false)
    }
  }

  return (
    <Screen back={back}>
      <Heading
        tag="EVIDENCE-GROUNDED"
        title="Ticker AI"
        note="Compare stocks or coins side by side, inspect audited SEC metrics, and fact-check claims against primary sources."
      />

      <View style={[s.row, { justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }]}>
        <View style={[s.row, { gap: 8 }]}>
          {(
            [
              ['ask', 'Research & Compare'],
              ['check', 'Fact-check'],
            ] as const
          ).map(([key, title]) => {
            const active = mode === key
            return (
              <Pressable
                key={key}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                onPress={() => {
                  setMode(key)
                  setError('')
                }}
                style={{
                  minHeight: 40,
                  paddingHorizontal: 14,
                  borderRadius: 12,
                  justifyContent: 'center',
                  backgroundColor: active ? c.tint : c.panel,
                  borderWidth: 1,
                  borderColor: active ? c.accent : c.line,
                }}
              >
                <Text
                  style={{ fontSize: 13.5, fontWeight: '600', color: active ? c.accent : c.muted }}
                >
                  {title}
                </Text>
              </Pressable>
            )
          })}
        </View>
        {mode === 'ask' && thread.length > 0 ? (
          <Link label="Clear session" onPress={() => setThread([])} />
        ) : null}
      </View>

      {mode === 'ask' ? (
        <View style={[s.row, { flexWrap: 'wrap', gap: 6 }]}>
          {starterPrompts.map((prompt) => (
            <Pressable
              key={prompt}
              accessibilityRole="button"
              disabled={loading}
              onPress={() => void submit(prompt)}
              style={({ pressed }) => ({
                maxWidth: '100%',
                paddingHorizontal: 11,
                paddingVertical: 8,
                borderRadius: 11,
                borderWidth: 1,
                borderColor: c.line,
                backgroundColor: c.panel,
                opacity: loading ? 0.5 : pressed ? 0.7 : 1,
              })}
            >
              <Text style={{ fontSize: 12.5, color: c.ink, fontWeight: '500' }}>{prompt}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}

      <View
        style={{
          backgroundColor: c.panel,
          borderColor: c.line,
          borderWidth: 1,
          borderRadius: 18,
          padding: 15,
          gap: 12,
        }}
      >
        <Field
          label={
            mode === 'ask'
              ? 'Ask about any tracked stock, coin, or pair to compare'
              : 'Paste any market claim to verify'
          }
          value={input}
          editable={!loading}
          maxLength={400}
          onChangeText={setInput}
          placeholder={
            mode === 'ask'
              ? `e.g. Compare ${stockA} vs ${stockB} free cash flow and P/E`
              : 'e.g. Apple gross margin is 48% or NVDA will hit $250 next year'
          }
        />
        <Button
          label={mode === 'ask' ? 'Run evidence research' : 'Verify claim'}
          disabled={input.trim().length < 4}
          busy={loading}
          onPress={() => void submit()}
        />
        {error ? <Notice message={error} /> : null}
      </View>

      {mode === 'ask' ? (
        thread.map((turn) => (
          <View
            key={turn.response.runId}
            style={{
              backgroundColor: c.panel,
              borderColor: c.line,
              borderWidth: 1,
              borderRadius: 18,
              padding: 16,
              gap: 12,
            }}
          >
            <Text style={[s.label, { color: c.ink, fontSize: 16 }]}>{turn.question}</Text>
            <ResearchResultBlock research={turn.response} />
          </View>
        ))
      ) : check ? (
        <View
          style={{
            backgroundColor: c.panel,
            borderColor: c.line,
            borderWidth: 1,
            borderRadius: 18,
            padding: 16,
            gap: 10,
          }}
        >
          <Text style={[s.label, { color: c.ink }]}>“{check.claim}”</Text>
          <View style={[s.row, { justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }]}>
            <View
              style={{
                paddingHorizontal: 10,
                paddingVertical: 4,
                borderRadius: 8,
                borderWidth: 1,
                borderColor: c.line,
                backgroundColor: c.bg,
              }}
            >
              <Text
                style={{
                  fontSize: 13,
                  fontWeight: '700',
                  color: verdictTone(check.response.verdict, c),
                }}
              >
                {verdictLabels[check.response.verdict]}
              </Text>
            </View>
            <Text style={{ fontSize: 12, color: c.muted }}>
              {engineLabels[check.response.engine]} · {check.response.latencyMs} ms
              {check.response.cached ? ' · Cached' : ''}
            </Text>
          </View>
          <Text style={[s.body, { color: c.ink }]}>{check.response.explanation}</Text>
          <CitationList citations={check.response.citations} />
        </View>
      ) : null}
    </Screen>
  )
}

export function CommunitySummaryCard({
  summary,
  loading,
  error,
  onClose,
}: {
  summary?: CommunitySummaryResponse
  loading: boolean
  error?: string
  onClose?: () => void
}) {
  const c = useColors()
  if (loading) {
    return (
      <View
        style={[
          s.row,
          {
            backgroundColor: c.panel,
            borderColor: c.line,
            borderWidth: 1,
            borderRadius: 15,
            padding: 14,
            gap: 10,
          },
        ]}
      >
        <ActivityIndicator size="small" color={c.accent} />
        <Text style={[s.small, { color: c.muted }]}>
          Summarizing community bull/bear arguments against primary evidence…
        </Text>
      </View>
    )
  }
  if (error) return <Notice message={error} />
  if (!summary) return null

  return (
    <View
      style={{
        backgroundColor: c.panel,
        borderColor: c.accent,
        borderWidth: 1,
        borderRadius: 16,
        padding: 15,
        gap: 12,
      }}
    >
      <View style={[s.row, { justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }]}>
        <View style={[s.row, { gap: 6 }]}>
          <Sparkles size={16} color={c.accent} />
          <Text style={[s.label, { color: c.ink }]}>Community Thread Brief</Text>
        </View>
        {onClose ? <Link label="Hide" onPress={onClose} /> : null}
      </View>

      <Text style={{ fontSize: 12, fontWeight: '600', color: c.accent }}>
        {engineLabels[summary.engine]} · {summary.latencyMs} ms
        {summary.cached ? ' · Cached' : ''} · {summary.commentCount} posts ·{' '}
        {summary.participantCount} members
      </Text>

      <Text style={[s.small, { color: c.ink, lineHeight: 20 }]}>{summary.overview}</Text>

      {summary.bullishCase.length > 0 ? (
        <View style={{ gap: 6, paddingTop: 8, borderTopWidth: 1, borderColor: c.line }}>
          <Text style={{ fontSize: 12.5, fontWeight: '700', color: c.gain }}>
            STRONGEST BULLISH CASE
          </Text>
          {summary.bullishCase.map((item) => (
            <View key={`bull-${item.point}`} style={{ gap: 2 }}>
              <Text style={[s.small, { color: c.ink }]}>• {item.point}</Text>
              {item.authors.length || item.citationIds.length ? (
                <Text style={{ fontSize: 11.5, color: c.muted }}>
                  {item.authors.map((a) => `@${a}`).join(', ')}
                  {item.authors.length && item.citationIds.length ? ' · ' : ''}
                  {item.citationIds.map((id) => `[${id}]`).join(' ')}
                </Text>
              ) : null}
            </View>
          ))}
        </View>
      ) : null}

      {summary.bearishCase.length > 0 ? (
        <View style={{ gap: 6, paddingTop: 8, borderTopWidth: 1, borderColor: c.line }}>
          <Text style={{ fontSize: 12.5, fontWeight: '700', color: c.loss }}>
            STRONGEST BEARISH CASE
          </Text>
          {summary.bearishCase.map((item) => (
            <View key={`bear-${item.point}`} style={{ gap: 2 }}>
              <Text style={[s.small, { color: c.ink }]}>• {item.point}</Text>
              {item.authors.length || item.citationIds.length ? (
                <Text style={{ fontSize: 11.5, color: c.muted }}>
                  {item.authors.map((a) => `@${a}`).join(', ')}
                  {item.authors.length && item.citationIds.length ? ' · ' : ''}
                  {item.citationIds.map((id) => `[${id}]`).join(' ')}
                </Text>
              ) : null}
            </View>
          ))}
        </View>
      ) : null}

      {summary.contestedClaims.length > 0 ? (
        <View style={{ gap: 6, paddingTop: 8, borderTopWidth: 1, borderColor: c.line }}>
          <Text style={{ fontSize: 12.5, fontWeight: '700', color: c.accent }}>
            CONTESTED CLAIMS
          </Text>
          {summary.contestedClaims.map((item) => (
            <View key={`contested-${item.claim}`} style={{ gap: 2 }}>
              <Text style={[s.small, { color: c.ink }]}>• {item.claim}</Text>
              <Text style={{ fontSize: 12, color: c.muted }}>
                {item.status}
                {item.citationIds.length
                  ? ` · ${item.citationIds.map((id) => `[${id}]`).join(' ')}`
                  : ''}
              </Text>
            </View>
          ))}
        </View>
      ) : null}

      {summary.unansweredQuestions.length > 0 ? (
        <View style={{ gap: 4, paddingTop: 8, borderTopWidth: 1, borderColor: c.line }}>
          <Text style={{ fontSize: 12, fontWeight: '700', color: c.muted }}>
            UNANSWERED QUESTIONS
          </Text>
          {summary.unansweredQuestions.map((q) => (
            <Text key={q} style={[s.small, { color: c.muted }]}>
              • {q}
            </Text>
          ))}
        </View>
      ) : null}

      <CitationList citations={summary.citations} />
      <Text style={{ fontSize: 11.5, color: c.muted }}>{summary.disclaimer}</Text>
    </View>
  )
}

export function ThesisCheckCard({
  result,
  loading,
  error,
}: {
  result?: ThesisCheckResponse
  loading: boolean
  error?: string
}) {
  const c = useColors()
  if (loading) {
    return (
      <View style={[s.row, { gap: 8, paddingTop: 8, borderTopWidth: 1, borderColor: c.line }]}>
        <ActivityIndicator size="small" color={c.accent} />
        <Text style={[s.small, { color: c.muted }]}>
          Evaluating thesis against latest quotes & SEC filings…
        </Text>
      </View>
    )
  }
  if (error) return <Notice message={error} />
  if (!result) return null

  return (
    <View
      style={{
        backgroundColor: c.bg,
        borderColor: c.line,
        borderWidth: 1,
        borderRadius: 14,
        padding: 12,
        gap: 10,
      }}
    >
      <View style={[s.row, { flexWrap: 'wrap', gap: 6 }]}>
        <View
          style={{
            paddingHorizontal: 8,
            paddingVertical: 3,
            borderRadius: 7,
            borderWidth: 1,
            borderColor: c.line,
            backgroundColor: c.panel,
          }}
        >
          <Text style={{ fontSize: 11.5, fontWeight: '700', color: thesisTone(result.verdict, c) }}>
            {thesisVerdictLabels[result.verdict]}
          </Text>
        </View>
        <View
          style={{
            paddingHorizontal: 8,
            paddingVertical: 3,
            borderRadius: 7,
            borderWidth: 1,
            borderColor: c.line,
            backgroundColor: c.panel,
          }}
        >
          <Text
            style={{
              fontSize: 11.5,
              fontWeight: '700',
              color: invalidationTone(result.invalidationStatus, c),
            }}
          >
            {invalidationStatusLabels[result.invalidationStatus]}
          </Text>
        </View>
        <Text style={{ fontSize: 11, color: c.muted, marginLeft: 'auto' }}>
          {engineLabels[result.engine]} · {result.latencyMs} ms
          {result.cached ? ' · Cached' : ''}
        </Text>
      </View>

      <Text style={[s.small, { color: c.ink, lineHeight: 20 }]}>{result.summary}</Text>

      {result.signals.length > 0 ? (
        <View style={{ gap: 6 }}>
          {result.signals.map((sig) => (
            <View key={`${sig.stance}-${sig.text}`} style={{ gap: 2 }}>
              <View style={[s.row, { gap: 5, flexWrap: 'wrap' }]}>
                <Text
                  style={{
                    fontSize: 10.5,
                    fontWeight: '700',
                    color:
                      sig.stance === 'supports'
                        ? c.gain
                        : sig.stance === 'weakens'
                          ? c.loss
                          : c.muted,
                  }}
                >
                  {sig.stance.toUpperCase()}
                </Text>
                {sig.isNew ? (
                  <Text style={{ fontSize: 10.5, fontWeight: '700', color: c.accent }}>NEW</Text>
                ) : null}
                <Text style={{ fontSize: 11, color: c.accent }}>
                  {sig.citationIds.map((id) => `[${id}]`).join(' ')}
                </Text>
              </View>
              <Text style={[s.small, { color: c.ink }]}>{sig.text}</Text>
            </View>
          ))}
        </View>
      ) : null}

      {result.watchNext.length > 0 ? (
        <View style={{ gap: 3 }}>
          <Text style={{ fontSize: 11.5, fontWeight: '700', color: c.muted }}>WATCH NEXT</Text>
          {result.watchNext.map((item) => (
            <Text key={item} style={[s.small, { color: c.muted }]}>
              • {item}
            </Text>
          ))}
        </View>
      ) : null}

      <CitationList citations={result.citations} />
    </View>
  )
}

export function InlineClaimVerdict({
  result,
  loading,
  error,
}: {
  result?: FactCheckResponse
  loading: boolean
  error?: string
}) {
  const c = useColors()
  if (loading) return <ActivityIndicator size="small" color={c.accent} />
  if (error) return <Text style={[s.small, { color: c.danger }]}>{error}</Text>
  if (!result) return null
  return (
    <View
      style={{
        backgroundColor: c.panel,
        borderColor: c.line,
        borderWidth: 1,
        borderRadius: 12,
        padding: 10,
        gap: 6,
      }}
    >
      <View style={[s.row, { justifyContent: 'space-between', flexWrap: 'wrap' }]}>
        <Text style={{ fontSize: 12.5, fontWeight: '700', color: verdictTone(result.verdict, c) }}>
          Claim check: {verdictLabels[result.verdict]}
        </Text>
        <Text style={{ fontSize: 11, color: c.muted }}>
          {engineLabels[result.engine]} · {result.latencyMs} ms
        </Text>
      </View>
      <Text style={[s.small, { color: c.ink }]}>{result.explanation}</Text>
    </View>
  )
}
