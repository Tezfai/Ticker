import * as Crypto from 'expo-crypto'
import * as SecureStore from 'expo-secure-store'
import ChevronDown from 'lucide-react-native/icons/chevron-down'
import ChevronUp from 'lucide-react-native/icons/chevron-up'
import Eye from 'lucide-react-native/icons/eye'
import EyeOff from 'lucide-react-native/icons/eye-off'
import Plus from 'lucide-react-native/icons/plus'
import Sparkles from 'lucide-react-native/icons/sparkles'
import { useEffect, useRef, useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { runThesisCheck, type ThesisCheckResponse } from './analyst'
import { ThesisCheckCard } from './analyst-ui'
import { apiOrigin } from './api'
import { formatChartValue, formatShortDate } from './chart'
import { type Disclosure, disclosureLabels, disclosureOptions } from './community'
import { changeText, when } from './crypto'
import { ChangeBadge } from './price-chart'
import { RecordError, readRecord, recordKey, sessionStore } from './sessionStore'
import {
  appendRevision,
  canResolve,
  createThesis,
  daysRemaining,
  decodeTheses,
  directionLabels,
  horizonLabels,
  invalidateThesis,
  latestVersion,
  maxTheses,
  maxVersions,
  outcomeLabels,
  parseTargetPrice,
  resolveThesis,
  type Thesis,
  type ThesisAssetKind,
  type ThesisDirection,
  type ThesisDraft,
  type ThesisHorizon,
  thesisDirections,
  thesisHorizons,
  thesisStats,
  unrealizedReturnPct,
  validateThesisInput,
} from './theses'
import { twoWays } from './typed'
import { Button, Field, Link, Notice, RecordNotice, s, useColors } from './ui'
import { trackUsage } from './usage'

const store = sessionStore(SecureStore)

export function useTheses(userId: string) {
  const key = recordKey('theses', userId)
  const [items, setItems] = useState<Thesis[]>([])
  const [loaded, setLoaded] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [damaged, setDamaged] = useState(false)
  const lock = useRef(false)
  /** False until the list was read, so that a failed read never leads to an overwrite. */
  const readable = useRef(false)
  const read = () => readRecord(store, key, 'theses', decodeTheses)

  // biome-ignore lint/correctness/useExhaustiveDependencies: read depends on key alone
  useEffect(() => {
    let active = true
    readable.current = false
    read()
      .then(
        (value) => {
          if (!active) return
          readable.current = true
          setItems(value)
        },
        (e) => {
          if (!active) return
          setDamaged(e instanceof RecordError && e.damaged)
          setError(e.message)
        },
      )
      .finally(() => {
        if (active) setLoaded(true)
      })
    return () => {
      active = false
    }
  }, [key])

  async function persist(next: Thesis[]) {
    await store.setItem(key, JSON.stringify(next))
    readable.current = true
    setItems(next)
  }

  async function run(mutator: (current: Thesis[]) => Thesis[]) {
    if (lock.current) return false
    lock.current = true
    setBusy(true)
    setError('')
    try {
      const next = mutator(readable.current ? items : await read())
      await persist(next)
      return true
    } catch (e) {
      if (e instanceof RecordError) setDamaged(e.damaged)
      setError(e instanceof Error ? e.message : 'Couldn’t save thesis. Try again.')
      return false
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  return {
    items,
    loaded,
    busy,
    error,
    damaged,
    /** Only for a damaged list, after the reader confirmed it. */
    reset: async () => {
      if (lock.current || !damaged) return
      try {
        await store.removeItem(key)
        readable.current = true
        setDamaged(false)
        setError('')
      } catch {
        setError('Couldn’t delete the damaged theses. Try again.')
      }
    },
    clearError: () => setError(''),
    add: (draft: ThesisDraft) =>
      run((current) => {
        if (current.length >= maxTheses)
          throw new Error(`This device stores up to ${maxTheses} structured theses.`)
        const id = Crypto.randomUUID()
        return [createThesis(draft, id, Date.now()), ...current]
      }),
    revise: (
      id: string,
      update: {
        summary: string
        catalysts?: string
        invalidation: string
        targetPrice?: number | null
        note: string
      },
    ) =>
      run((current) =>
        current.map((t) => (t.id === id ? appendRevision(t, update, Date.now()) : t)),
      ),
    resolve: (id: string, exitPrice: number, exitAt: string) =>
      run((current) =>
        current.map((t) => (t.id === id ? resolveThesis(t, exitPrice, exitAt, Date.now()) : t)),
      ),
    invalidate: (id: string, exitPrice: number, exitAt: string, reason: string) =>
      run((current) =>
        current.map((t) =>
          t.id === id ? invalidateThesis(t, exitPrice, exitAt, reason, Date.now()) : t,
        ),
      ),
    toggleHidden: (id: string) =>
      run((current) => current.map((t) => (t.id === id ? { ...t, hidden: !t.hidden } : t))),
  }
}

export type ThesesHandle = ReturnType<typeof useTheses>

function Badge({ label, color }: { label: string; color: string }) {
  const c = useColors()
  return (
    <View
      style={{
        paddingHorizontal: 8,
        paddingVertical: 3,
        borderRadius: 7,
        borderWidth: 1,
        borderColor: c.line,
        backgroundColor: c.bg,
      }}
    >
      <Text style={{ fontSize: 11.5, fontWeight: '600', color }}>{label}</Text>
    </View>
  )
}

function PillRow<T extends string>({
  options,
  selected,
  labelOf,
  colorOf,
  onSelect,
  disabled,
}: {
  options: readonly T[]
  selected: T
  labelOf: (v: T) => string
  colorOf?: (v: T, active: boolean) => string
  onSelect: (v: T) => void
  disabled?: boolean
}) {
  const c = useColors()
  return (
    <View style={[s.row, { flexWrap: 'wrap', gap: 6 }]}>
      {options.map((opt) => {
        const active = opt === selected
        const textColor = colorOf ? colorOf(opt, active) : active ? c.ink : c.muted
        return (
          <Pressable
            key={opt}
            accessibilityRole="radio"
            accessibilityState={{ checked: active }}
            disabled={disabled}
            onPress={() => onSelect(opt)}
            style={{
              paddingHorizontal: 11,
              paddingVertical: 7,
              borderRadius: 10,
              borderWidth: 1,
              borderColor: active ? c.accent : c.line,
              backgroundColor: active ? c.panel : 'transparent',
            }}
          >
            <Text style={{ fontSize: 12.5, fontWeight: '600', color: textColor }}>
              {labelOf(opt)}
            </Text>
          </Pressable>
        )
      })}
    </View>
  )
}

function ThesisCard({
  thesis,
  currentPrice,
  quoteAt,
  stale,
  now,
  theses,
}: {
  thesis: Thesis
  currentPrice: number | null
  quoteAt: string | null
  stale: boolean
  now: number
  theses: ThesesHandle
}) {
  const c = useColors()
  const fx = thesis.assetKind === 'FX'
  const latest = latestVersion(thesis)
  const [showHistory, setShowHistory] = useState(false)
  const [mode, setMode] = useState<'none' | 'revise' | 'invalidate'>('none')
  const [summary, setSummary] = useState(latest.summary)
  const [catalysts, setCatalysts] = useState(latest.catalysts)
  const [invalidation, setInvalidation] = useState(latest.invalidation)
  const [target, setTarget] = useState(
    latest.targetPrice !== null ? String(latest.targetPrice) : '',
  )
  const [note, setNote] = useState('')
  const [formError, setFormError] = useState('')
  const [aiCheck, setAiCheck] = useState<{
    loading: boolean
    result?: ThesisCheckResponse
    error?: string
  }>({ loading: false })

  async function runEvidenceCheck() {
    if (aiCheck.loading) return
    setAiCheck({ loading: true })
    try {
      const result = await runThesisCheck(apiOrigin(), {
        assetKind: thesis.assetKind,
        assetId: thesis.assetId,
        symbol: thesis.symbol,
        direction: thesis.direction,
        summary: latest.summary,
        invalidation: latest.invalidation,
        catalysts: latest.catalysts,
        entryPrice: thesis.entryPrice,
        targetPrice: latest.targetPrice,
        createdAt: thesis.createdAt,
      })
      trackUsage('thesisChecks')
      setAiCheck({ loading: false, result })
    } catch {
      setAiCheck({ loading: false, error: 'Evidence check unavailable right now.' })
    }
  }

  const dirColor =
    thesis.direction === 'bullish' ? c.gain : thesis.direction === 'bearish' ? c.loss : c.muted
  const livePrice = !stale && currentPrice ? currentPrice : null
  const liveReturn = thesis.resolution
    ? thesis.resolution.returnPct
    : unrealizedReturnPct(thesis, livePrice)
  const ready = canResolve(thesis, now)
  const left = daysRemaining(thesis, now)

  async function submitRevision() {
    setFormError('')
    const parsedTarget = parseTargetPrice(target)
    if (parsedTarget === 'invalid') {
      setFormError(twoWays(target) ?? 'Target price must be a positive number.')
      return
    }
    const issue = validateThesisInput({
      summary,
      catalysts,
      invalidation,
      targetPrice: parsedTarget,
      entryPrice: thesis.entryPrice,
    })
    if (issue) {
      setFormError(issue)
      return
    }
    if (note.trim().length < 3) {
      setFormError('Add a short revision note (at least 3 characters).')
      return
    }
    const ok = await theses.revise(thesis.id, {
      summary,
      catalysts,
      invalidation,
      targetPrice: parsedTarget,
      note,
    })
    if (ok) {
      setNote('')
      setMode('none')
    }
  }

  async function submitInvalidation() {
    setFormError('')
    if (!livePrice || !quoteAt) {
      setFormError('A fresh price is required to record exit value.')
      return
    }
    if (note.trim().length < 3) {
      setFormError('Explain what invalidated the thesis (at least 3 characters).')
      return
    }
    const ok = await theses.invalidate(thesis.id, livePrice, quoteAt, note)
    if (ok) {
      setNote('')
      setMode('none')
    }
  }

  const outcomeColor =
    thesis.resolution?.outcome === 'hit'
      ? c.gain
      : thesis.resolution?.outcome === 'missed'
        ? c.loss
        : c.muted

  return (
    <View
      style={{
        backgroundColor: c.panel,
        borderColor: c.line,
        borderWidth: 1,
        borderRadius: 16,
        padding: 15,
        gap: 10,
        opacity: thesis.hidden ? 0.72 : 1,
      }}
    >
      <View style={[s.row, { flexWrap: 'wrap', gap: 6 }]}>
        <Badge label={`Forecast · ${directionLabels[thesis.direction]}`} color={dirColor} />
        <Badge label={horizonLabels[thesis.horizon]} color={c.muted} />
        <Badge label={`v${latest.version}`} color={c.muted} />
        {thesis.disclosure !== 'undisclosed' ? (
          <Badge
            label={disclosureLabels[thesis.disclosure]}
            color={
              thesis.disclosure === 'long'
                ? c.gain
                : thesis.disclosure === 'short'
                  ? c.loss
                  : c.muted
            }
          />
        ) : null}
        {thesis.resolution ? (
          <Badge label={outcomeLabels[thesis.resolution.outcome]} color={outcomeColor} />
        ) : (
          <Badge label={ready ? 'Ready to resolve' : `${left}d left`} color={c.accent} />
        )}
        {thesis.hidden ? <Badge label="Hidden" color={c.muted} /> : null}
      </View>

      <Text style={[s.body, { color: c.ink, fontWeight: '500' }]}>{latest.summary}</Text>

      <View
        style={{
          gap: 5,
          paddingTop: 10,
          borderTopWidth: 1,
          borderColor: c.line,
        }}
      >
        <View style={[s.row, { justifyContent: 'space-between', flexWrap: 'wrap' }]}>
          <Text style={[s.small, { color: c.muted, fontVariant: ['tabular-nums'] }]}>
            Entry {formatChartValue(thesis.entryPrice, fx)} · {thesis.entrySource} ·{' '}
            {formatShortDate(thesis.createdAt)}
          </Text>
          {liveReturn !== null ? <ChangeBadge change={liveReturn} size="sm" /> : null}
        </View>
        {latest.targetPrice !== null ? (
          <Text style={[s.small, { color: c.muted, fontVariant: ['tabular-nums'] }]}>
            Target:{' '}
            <Text style={{ color: c.ink, fontWeight: '600' }}>
              {formatChartValue(latest.targetPrice, fx)}
            </Text>
          </Text>
        ) : null}
        {latest.catalysts ? (
          <Text style={[s.small, { color: c.muted }]}>
            Catalysts: <Text style={{ color: c.ink }}>{latest.catalysts}</Text>
          </Text>
        ) : null}
        <Text style={[s.small, { color: c.muted }]}>
          Invalidation: <Text style={{ color: c.ink }}>{latest.invalidation}</Text>
        </Text>
        {thesis.resolution ? (
          <Text style={[s.small, { color: outcomeColor, fontVariant: ['tabular-nums'] }]}>
            {outcomeLabels[thesis.resolution.outcome]} at{' '}
            {formatChartValue(thesis.resolution.exitPrice, fx)} (
            {changeText(thesis.resolution.returnPct)}) · {thesis.resolution.reason}
          </Text>
        ) : (
          <Text style={[s.small, { color: c.muted }]}>
            Resolves {formatShortDate(thesis.resolveAt)}
          </Text>
        )}
      </View>

      <View style={[s.row, { flexWrap: 'wrap', gap: 14 }]}>
        {thesis.versions.length > 1 ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => setShowHistory((v) => !v)}
            style={[s.row, { gap: 4, minHeight: 36 }]}
          >
            <Text style={{ fontSize: 13.5, fontWeight: '600', color: c.muted }}>
              History ({thesis.versions.length})
            </Text>
            {aiCheck.loading || aiCheck.result || aiCheck.error ? (
              <ThesisCheckCard
                loading={aiCheck.loading}
                result={aiCheck.result}
                error={aiCheck.error}
              />
            ) : null}

            {showHistory ? (
              <ChevronUp size={15} color={c.muted} />
            ) : (
              <ChevronDown size={15} color={c.muted} />
            )}
          </Pressable>
        ) : null}
        {!thesis.resolution ? (
          <Pressable
            accessibilityRole="button"
            disabled={aiCheck.loading || theses.busy}
            onPress={() => void runEvidenceCheck()}
            style={[s.row, { gap: 4, minHeight: 36 }]}
          >
            <Sparkles size={14} color={c.accent} />
            <Text style={{ fontSize: 13.5, fontWeight: '600', color: c.accent }}>
              {aiCheck.result ? 'Recheck evidence' : 'Check vs. evidence'}
            </Text>
          </Pressable>
        ) : null}
        {!thesis.resolution && ready && livePrice && quoteAt ? (
          <Link
            label="Resolve now"
            disabled={theses.busy}
            onPress={() => void theses.resolve(thesis.id, livePrice, quoteAt)}
          />
        ) : null}
        {!thesis.resolution && thesis.versions.length < maxVersions ? (
          <Link
            label={mode === 'revise' ? 'Cancel revision' : 'Add revision'}
            disabled={theses.busy}
            onPress={() => {
              setFormError('')
              setSummary(latest.summary)
              setCatalysts(latest.catalysts)
              setInvalidation(latest.invalidation)
              setTarget(latest.targetPrice !== null ? String(latest.targetPrice) : '')
              setNote('')
              setMode(mode === 'revise' ? 'none' : 'revise')
            }}
          />
        ) : null}
        {!thesis.resolution ? (
          <Link
            label={mode === 'invalidate' ? 'Cancel' : 'Invalidate'}
            disabled={theses.busy}
            onPress={() => {
              setFormError('')
              setNote('')
              setMode(mode === 'invalidate' ? 'none' : 'invalidate')
            }}
          />
        ) : null}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={thesis.hidden ? 'Show thesis' : 'Hide thesis'}
          disabled={theses.busy}
          onPress={() => void theses.toggleHidden(thesis.id)}
          style={[s.row, { gap: 4, minHeight: 36, marginLeft: 'auto' }]}
        >
          {thesis.hidden ? <Eye size={15} color={c.muted} /> : <EyeOff size={15} color={c.muted} />}
          <Text style={{ fontSize: 13, fontWeight: '600', color: c.muted }}>
            {thesis.hidden ? 'Show' : 'Hide'}
          </Text>
        </Pressable>
      </View>

      {aiCheck.loading || aiCheck.result || aiCheck.error ? (
        <ThesisCheckCard loading={aiCheck.loading} result={aiCheck.result} error={aiCheck.error} />
      ) : null}

      {showHistory ? (
        <View style={{ gap: 8, paddingTop: 10, borderTopWidth: 1, borderColor: c.line }}>
          {thesis.versions.map((v) => (
            <View key={v.version} style={{ gap: 3 }}>
              <Text style={[s.small, { color: c.accent, fontWeight: '600' }]}>
                v{v.version} · {when(v.createdAt)}
              </Text>
              <Text style={[s.small, { color: c.ink }]}>{v.summary}</Text>
              {v.note ? (
                <Text style={[s.small, { color: c.muted }]}>Change note: {v.note}</Text>
              ) : null}
            </View>
          ))}
        </View>
      ) : null}

      {mode === 'revise' ? (
        <View style={{ gap: 10, paddingTop: 10, borderTopWidth: 1, borderColor: c.line }}>
          <Text style={[s.small, { color: c.muted }]}>
            Appends immutable v{latest.version + 1}. Earlier versions remain preserved.
          </Text>
          <Field
            label="Updated forecast summary"
            value={summary}
            onChangeText={setSummary}
            multiline
            maxLength={500}
          />
          <Field
            label="Invalidation condition"
            value={invalidation}
            onChangeText={setInvalidation}
            maxLength={300}
          />
          <Field
            label="Catalysts (optional)"
            value={catalysts}
            onChangeText={setCatalysts}
            maxLength={300}
          />
          <Field
            label={`Target price in ${thesis.currency} (optional)`}
            value={target}
            onChangeText={(text) => {
              setTarget(text)
              setFormError('')
            }}
            keyboardType="decimal-pad"
          />
          <Field
            label="What changed? (required)"
            value={note}
            onChangeText={setNote}
            maxLength={200}
            placeholder="e.g. Updated after quarterly filing"
          />
          {formError ? <Notice message={formError} /> : null}
          <Button
            label={`Save v${latest.version + 1}`}
            busy={theses.busy}
            onPress={() => void submitRevision()}
          />
        </View>
      ) : null}

      {mode === 'invalidate' ? (
        <View style={{ gap: 10, paddingTop: 10, borderTopWidth: 1, borderColor: c.line }}>
          <Text style={[s.small, { color: c.muted }]}>
            Records this forecast as invalidated at the current price. It stays counted in your
            calibration record.
          </Text>
          <Field
            label="What invalidated your thesis?"
            value={note}
            onChangeText={setNote}
            maxLength={200}
            placeholder="e.g. Margin guidance fell below threshold"
          />
          {formError ? <Notice message={formError} /> : null}
          <Button
            label="Confirm invalidation"
            secondary
            busy={theses.busy}
            onPress={() => void submitInvalidation()}
          />
        </View>
      ) : null}
    </View>
  )
}

export function ThesisSection({
  assetKind,
  assetId,
  symbol,
  currency,
  currentPrice,
  quoteAt,
  source,
  stale,
  now,
  theses,
}: {
  assetKind: ThesisAssetKind
  assetId: string
  symbol: string
  currency: 'USD' | 'CAD'
  currentPrice: number | null
  quoteAt: string | null
  source: string
  stale: boolean
  now: number
  theses: ThesesHandle
}) {
  const c = useColors()
  const [creating, setCreating] = useState(false)
  const [direction, setDirection] = useState<ThesisDirection>('bullish')
  const [horizon, setHorizon] = useState<ThesisHorizon>('30d')
  const [disclosure, setDisclosure] = useState<Disclosure>('undisclosed')
  const [summary, setSummary] = useState('')
  const [catalysts, setCatalysts] = useState('')
  const [invalidation, setInvalidation] = useState('')
  const [target, setTarget] = useState('')
  const [formError, setFormError] = useState('')

  const matching = theses.items.filter(
    (t) => t.assetKind === assetKind && t.assetId === assetId && !t.hidden,
  )
  const hiddenCount = theses.items.filter(
    (t) => t.assetKind === assetKind && t.assetId === assetId && t.hidden,
  ).length
  const livePrice = !stale && currentPrice ? currentPrice : null

  async function submit() {
    setFormError('')
    if (!livePrice || !quoteAt) {
      setFormError('A fresh current price is required before anchoring a thesis.')
      return
    }
    const parsedTarget = parseTargetPrice(target)
    if (parsedTarget === 'invalid') {
      setFormError(twoWays(target) ?? 'Target price must be a positive number.')
      return
    }
    const issue = validateThesisInput({
      summary,
      catalysts,
      invalidation,
      targetPrice: parsedTarget,
      entryPrice: livePrice,
    })
    if (issue) {
      setFormError(issue)
      return
    }
    const ok = await theses.add({
      assetKind,
      assetId,
      symbol,
      currency,
      direction,
      horizon,
      disclosure,
      summary,
      catalysts,
      invalidation,
      targetPrice: parsedTarget,
      entryPrice: livePrice,
      entryAt: quoteAt,
      entrySource: source,
    })
    if (ok) {
      setSummary('')
      setCatalysts('')
      setInvalidation('')
      setTarget('')
      setDisclosure('undisclosed')
      setCreating(false)
    }
  }

  return (
    <View style={{ gap: 12 }}>
      <View style={[s.row, { justifyContent: 'space-between', flexWrap: 'wrap' }]}>
        <Text accessibilityRole="header" style={{ color: c.ink, fontSize: 21, fontWeight: '600' }}>
          Structured theses
        </Text>
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            setFormError('')
            theses.clearError()
            setCreating((v) => !v)
          }}
          style={[s.row, { gap: 5, minHeight: 40 }]}
        >
          <Plus size={16} color={c.accent} />
          <Text style={[s.label, { color: c.accent }]}>{creating ? 'Cancel' : 'New thesis'}</Text>
        </Pressable>
      </View>

      <RecordNotice what="theses" {...theses} />

      {creating ? (
        <View
          style={{
            backgroundColor: c.panel,
            borderColor: c.line,
            borderWidth: 1,
            borderRadius: 16,
            padding: 15,
            gap: 12,
          }}
        >
          <Text style={[s.small, { color: c.muted }]}>
            Forecasts are stored locally with immutable version history and evaluated against the
            anchored entry price. Not investment advice.
          </Text>
          {livePrice ? (
            <Text style={[s.small, { color: c.ink, fontVariant: ['tabular-nums'] }]}>
              Entry anchor: {formatChartValue(livePrice, assetKind === 'FX')} ({source})
            </Text>
          ) : (
            <Notice message="Waiting for a fresh quote to anchor this thesis." />
          )}
          <View style={{ gap: 6 }}>
            <Text style={[s.small, { color: c.muted }]}>Direction</Text>
            <PillRow
              options={thesisDirections}
              selected={direction}
              labelOf={(v) => directionLabels[v]}
              colorOf={(v, active) =>
                !active ? c.muted : v === 'bullish' ? c.gain : v === 'bearish' ? c.loss : c.ink
              }
              onSelect={setDirection}
              disabled={theses.busy}
            />
          </View>
          <View style={{ gap: 6 }}>
            <Text style={[s.small, { color: c.muted }]}>Horizon</Text>
            <PillRow
              options={thesisHorizons}
              selected={horizon}
              labelOf={(v) => horizonLabels[v]}
              onSelect={setHorizon}
              disabled={theses.busy}
            />
          </View>
          <Field
            label="Forecast summary"
            value={summary}
            onChangeText={setSummary}
            multiline
            maxLength={500}
            placeholder={`Why are you ${direction} on ${symbol}?`}
          />
          <Field
            label="Invalidation condition (required)"
            value={invalidation}
            onChangeText={setInvalidation}
            maxLength={300}
            placeholder="What concrete evidence would prove this wrong?"
          />
          <Field
            label="Catalysts (optional)"
            value={catalysts}
            onChangeText={setCatalysts}
            maxLength={300}
            placeholder="Earnings, product launch, regulatory milestone..."
          />
          <Field
            label={`Target price in ${currency} (optional)`}
            value={target}
            onChangeText={(text) => {
              setTarget(text)
              setFormError('')
            }}
            keyboardType="decimal-pad"
            placeholder="Leave blank for directional threshold (±0.8%)"
          />
          <View style={{ gap: 6 }}>
            <Text style={[s.small, { color: c.muted }]}>Position disclosure</Text>
            <PillRow
              options={disclosureOptions}
              selected={disclosure}
              labelOf={(v) => disclosureLabels[v]}
              colorOf={(v, active) =>
                !active ? c.muted : v === 'long' ? c.gain : v === 'short' ? c.loss : c.ink
              }
              onSelect={setDisclosure}
              disabled={theses.busy}
            />
          </View>
          {formError ? <Notice message={formError} /> : null}
          <Button
            label="Record thesis (v1)"
            disabled={!livePrice}
            busy={theses.busy}
            onPress={() => void submit()}
          />
        </View>
      ) : null}

      {matching.length > 0 ? (
        matching.map((thesis) => (
          <ThesisCard
            key={thesis.id}
            thesis={thesis}
            currentPrice={currentPrice}
            quoteAt={quoteAt}
            stale={stale}
            now={now}
            theses={theses}
          />
        ))
      ) : !creating ? (
        <Text style={[s.small, { color: c.muted }]}>
          No visible theses for {symbol} yet. Record a timestamped forecast with invalidation
          criteria to track calibration over time.
          {hiddenCount > 0 ? ` (${hiddenCount} hidden in Profile)` : ''}
        </Text>
      ) : null}
    </View>
  )
}

export function AccountabilityCard({ userId }: { userId: string }) {
  const c = useColors()
  const theses = useTheses(userId)
  const [expanded, setExpanded] = useState(false)
  const stats = thesisStats(theses.items)

  if (!theses.loaded) return null
  if (theses.error && !theses.items.length) return <RecordNotice what="theses" {...theses} />

  return (
    <View
      style={{
        borderTopWidth: 1,
        borderColor: c.line,
        paddingTop: 18,
        gap: 12,
      }}
    >
      <View style={[s.row, { justifyContent: 'space-between' }]}>
        <Text style={[s.label, { color: c.ink, fontSize: 17 }]}>Theses & calibration</Text>
        <Text style={[s.small, { color: c.muted, fontVariant: ['tabular-nums'] }]}>
          {stats.total} recorded
        </Text>
      </View>

      {stats.total === 0 ? (
        <Text style={[s.small, { color: c.muted }]}>
          No theses recorded on this device yet. Open any coin or stock to record a versioned
          forecast.
        </Text>
      ) : (
        <>
          <View
            style={{
              backgroundColor: c.panel,
              borderColor: c.line,
              borderWidth: 1,
              borderRadius: 16,
              padding: 14,
              gap: 10,
            }}
          >
            <View style={[s.row, { justifyContent: 'space-between', flexWrap: 'wrap' }]}>
              <Text style={[s.small, { color: c.muted }]}>
                Active: <Text style={{ color: c.ink, fontWeight: '600' }}>{stats.active}</Text> ·
                Resolved: <Text style={{ color: c.ink, fontWeight: '600' }}>{stats.resolved}</Text>
              </Text>
              <Text
                style={[
                  s.small,
                  { color: c.accent, fontWeight: '600', fontVariant: ['tabular-nums'] },
                ]}
              >
                {stats.hitRatePct !== null
                  ? `${stats.hitRatePct.toFixed(0)}% hit rate`
                  : 'Unresolved'}
              </Text>
            </View>
            {stats.resolved > 0 ? (
              <Text style={[s.small, { color: c.muted, fontVariant: ['tabular-nums'] }]}>
                <Text style={{ color: c.gain, fontWeight: '600' }}>{stats.hits} hit</Text> ·{' '}
                <Text style={{ color: c.loss, fontWeight: '600' }}>{stats.misses} missed</Text> ·{' '}
                {stats.invalidated} invalidated
                {stats.avgReturnPct !== null ? ` · Avg ${changeText(stats.avgReturnPct)}` : ''}
              </Text>
            ) : null}
            <Text style={[s.small, { color: c.muted }]}>
              Includes all recorded forecasts
              {stats.hidden > 0 ? ` (${stats.hidden} hidden)` : ''}. Hidden theses remain in
              calibration totals.
            </Text>
          </View>

          <Link
            label={expanded ? 'Hide thesis list' : `View all ${stats.total} theses`}
            onPress={() => setExpanded((v) => !v)}
          />

          {expanded ? (
            <View style={{ gap: 8 }}>
              {theses.items.map((t) => {
                const latest = latestVersion(t)
                return (
                  <View
                    key={t.id}
                    style={{
                      backgroundColor: c.panel,
                      borderColor: c.line,
                      borderWidth: 1,
                      borderRadius: 14,
                      padding: 12,
                      gap: 6,
                    }}
                  >
                    <View style={[s.row, { justifyContent: 'space-between', flexWrap: 'wrap' }]}>
                      <Text style={[s.label, { color: c.ink }]}>
                        {t.symbol} · {directionLabels[t.direction]} ({t.horizon}) · v
                        {latest.version}
                      </Text>
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => void theses.toggleHidden(t.id)}
                        style={[s.row, { gap: 4 }]}
                      >
                        <Text style={[s.small, { color: c.accent, fontWeight: '600' }]}>
                          {t.hidden ? 'Unhide' : 'Hide'}
                        </Text>
                      </Pressable>
                    </View>
                    <Text numberOfLines={2} style={[s.small, { color: c.muted }]}>
                      {latest.summary}
                    </Text>
                    <Text style={[s.small, { color: c.muted, fontVariant: ['tabular-nums'] }]}>
                      {t.resolution
                        ? `${outcomeLabels[t.resolution.outcome]} (${changeText(t.resolution.returnPct)})`
                        : `Active · Resolves ${formatShortDate(t.resolveAt)}`}
                      {t.hidden ? ' · Hidden' : ''}
                    </Text>
                  </View>
                )
              })}
            </View>
          ) : null}
        </>
      )}
    </View>
  )
}
