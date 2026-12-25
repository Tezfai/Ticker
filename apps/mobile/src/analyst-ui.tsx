import * as WebBrowser from 'expo-web-browser'
import ArrowUpRight from 'lucide-react-native/icons/arrow-up-right'
import ShieldCheck from 'lucide-react-native/icons/shield-check'
import Sparkles from 'lucide-react-native/icons/sparkles'
import { useRef, useState } from 'react'
import { ActivityIndicator, Pressable, Text, View } from 'react-native'
import {
  type Citation,
  engineLabels,
  type FactCheckResponse,
  type FactCheckVerdict,
  type ResearchResponse,
  runFactCheck,
  runResearchQuery,
  verdictLabels,
} from './analyst'
import { apiOrigin } from './api'
import { Button, Field, Notice, s, useColors } from './ui'

function verdictTone(verdict: FactCheckVerdict, c: ReturnType<typeof useColors>) {
  if (verdict === 'supported') return c.gain
  if (verdict === 'contradicted') return c.loss
  if (verdict === 'mixed') return c.accent
  return c.muted
}

function CitationList({
  citations,
  onOpen,
}: {
  citations: Citation[]
  onOpen: (url: string) => void
}) {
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
            onPress={() => onOpen(href)}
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

  function openUrl(url: string) {
    void WebBrowser.openBrowserAsync(url).catch(() => {})
  }

  async function submit(override?: string) {
    const query = (override ?? text).trim()
    if (query.length < 4 || loading) return
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    const timer = setTimeout(() => controller.abort(), 16_000)
    setLoading(true)
    setError('')
    try {
      if (mode === 'ask') {
        const res = await runResearchQuery(
          apiOrigin(),
          { question: query, symbol, assetId, eventId },
          controller.signal,
        )
        setResearch(res)
        setCheck(null)
      } else {
        const res = await runFactCheck(
          apiOrigin(),
          { claim: query, symbol, assetId, eventId },
          controller.signal,
        )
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
        <View style={{ gap: 12, paddingTop: 10, borderTopWidth: 1, borderColor: c.line }}>
          <View style={[s.row, { justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }]}>
            <Text style={{ fontSize: 12, fontWeight: '600', color: c.accent }}>
              {engineLabels[research.engine]} · {research.latencyMs} ms
              {research.cached ? ' · Cached' : ''}
            </Text>
            <Text style={{ fontSize: 11.5, color: c.muted, fontVariant: ['tabular-nums'] }}>
              {research.model}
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

          <CitationList citations={research.citations} onOpen={openUrl} />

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
          <CitationList citations={check.citations} onOpen={openUrl} />
        </View>
      ) : null}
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
