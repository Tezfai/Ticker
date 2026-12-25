import * as WebBrowser from 'expo-web-browser'
import ArrowUpRight from 'lucide-react-native/icons/arrow-up-right'
import ChevronRight from 'lucide-react-native/icons/chevron-right'
import FileText from 'lucide-react-native/icons/file-text'
import { useEffect, useState } from 'react'
import { ActivityIndicator, Pressable, Text, View } from 'react-native'
import { AnalystPanel } from './analyst-ui'
import { apiOrigin } from './api'
import { formatChartValue, formatShortDate } from './chart'
import { eventTopic } from './community'
import { Discussion } from './discussion'
import { type EventDetailData, type Filing, importanceLabel, loadEvent } from './feed'
import { ChangeBadge } from './price-chart'
import { Link, Notice, Screen, s, useColors } from './ui'

const formatDateTime = (iso: string) =>
  new Date(iso).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })

function Pill({ label, tone }: { label: string; tone?: 'accent' | 'danger' | 'muted' }) {
  const c = useColors()
  const color = tone === 'accent' ? c.accent : tone === 'danger' ? c.danger : c.muted
  return (
    <View
      style={{
        paddingHorizontal: 9,
        paddingVertical: 4,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: c.line,
        backgroundColor: c.bg,
      }}
    >
      <Text style={{ fontSize: 12, fontWeight: '600', color }}>{label}</Text>
    </View>
  )
}

export function EventDetail({
  eventId,
  username,
  initial,
  back,
  onOpenStock,
  onSelectEvent,
}: {
  eventId: string
  username: string
  initial?: Filing
  back: () => void
  onOpenStock?: (symbol: string) => void
  onSelectEvent?: (filing: Filing) => void
}) {
  const c = useColors()
  const [data, setData] = useState<EventDetailData | null>(null)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [linkError, setLinkError] = useState(false)
  const [attempt, reload] = useState(0)

  // biome-ignore lint/correctness/useExhaustiveDependencies: attempt triggers reload
  useEffect(() => {
    const controller = new AbortController()
    let active = true
    const timer = setTimeout(() => controller.abort(), 15000)
    setLoading(true)
    setFailed(false)
    loadEvent(apiOrigin(), eventId, controller.signal)
      .then((result) => {
        if (active) setData(result)
      })
      .catch(() => {
        if (active) setFailed(true)
      })
      .finally(() => {
        clearTimeout(timer)
        if (active) setLoading(false)
      })
    return () => {
      active = false
      clearTimeout(timer)
      controller.abort()
    }
  }, [eventId, attempt])

  const event = data?.event ?? initial
  const reaction = data?.reaction ?? null
  const related = data?.related ?? []
  const revisions = event?.revisions?.length
    ? event.revisions
    : event
      ? [
          {
            id: event.id,
            form: event.form,
            title: event.title,
            filedAt: event.filedAt,
            reportDate: event.reportDate ?? null,
            amended: Boolean(event.amended),
            itemLabels: event.itemLabels ?? [],
            url: event.url,
            indexUrl: event.indexUrl ?? event.url,
          },
        ]
      : []

  function openUrl(url: string) {
    setLinkError(false)
    void WebBrowser.openBrowserAsync(url).catch(() => setLinkError(true))
  }

  return (
    <Screen back={back}>
      {event ? (
        <>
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
            <View style={[s.row, { flexWrap: 'wrap', gap: 6 }]}>
              <Pill label={`Form ${event.form}`} tone="accent" />
              <Pill
                label={importanceLabel(event.importance)}
                tone={event.importance >= 3 ? 'accent' : 'muted'}
              />
              {event.amended ? (
                <Pill
                  label={revisions.length > 1 ? `Amended · ${revisions.length} filings` : 'Amended'}
                  tone="danger"
                />
              ) : null}
            </View>

            <Text
              accessibilityRole="header"
              style={[s.title, { color: c.ink, fontSize: 27, lineHeight: 33 }]}
            >
              {event.title}
            </Text>

            {onOpenStock ? (
              <Pressable
                accessibilityRole="button"
                accessibilityHint={`Open ${event.company} stock page`}
                onPress={() => onOpenStock(event.symbol)}
                style={({ pressed }) => [
                  s.row,
                  {
                    alignSelf: 'flex-start',
                    paddingHorizontal: 12,
                    paddingVertical: 8,
                    borderRadius: 12,
                    borderWidth: 1,
                    borderColor: c.line,
                    backgroundColor: c.bg,
                    opacity: pressed ? 0.65 : 1,
                  },
                ]}
              >
                <Text style={[s.label, { color: c.ink }]}>{event.symbol}</Text>
                <Text style={[s.small, { color: c.muted }]}>{event.company}</Text>
                <ChevronRight size={15} color={c.accent} />
              </Pressable>
            ) : (
              <Text style={[s.label, { color: c.muted }]}>
                {event.symbol} · {event.company}
              </Text>
            )}

            <View
              style={{
                borderTopWidth: 1,
                borderColor: c.line,
                paddingTop: 12,
                gap: 6,
              }}
            >
              <View style={[s.row, { justifyContent: 'space-between', flexWrap: 'wrap' }]}>
                <Text style={[s.small, { color: c.muted }]}>Filed (published)</Text>
                <Text style={[s.small, { color: c.ink, fontVariant: ['tabular-nums'] }]}>
                  {formatDateTime(event.filedAt)}
                </Text>
              </View>
              {event.reportDate ? (
                <View style={[s.row, { justifyContent: 'space-between', flexWrap: 'wrap' }]}>
                  <Text style={[s.small, { color: c.muted }]}>Period / event date</Text>
                  <Text style={[s.small, { color: c.ink, fontVariant: ['tabular-nums'] }]}>
                    {formatShortDate(event.reportDate)} ({event.reportDate})
                  </Text>
                </View>
              ) : null}
              <View style={[s.row, { justifyContent: 'space-between', flexWrap: 'wrap' }]}>
                <Text style={[s.small, { color: c.muted }]}>Source</Text>
                <Text style={[s.small, { color: c.muted }]}>
                  {data?.source ?? 'SEC EDGAR'}
                  {data?.checkedAt ? ` · Checked ${formatDateTime(data.checkedAt)}` : ''}
                </Text>
              </View>
            </View>
          </View>

          {event.itemLabels && event.itemLabels.length > 0 ? (
            <View
              style={{
                backgroundColor: c.panel,
                borderColor: c.line,
                borderWidth: 1,
                borderRadius: 16,
                padding: 16,
                gap: 10,
              }}
            >
              <Text style={[s.label, { color: c.ink, fontSize: 17 }]}>Disclosed items</Text>
              {event.itemLabels.map((item) => (
                <View
                  key={item}
                  style={[
                    s.row,
                    {
                      alignItems: 'flex-start',
                      paddingTop: 8,
                      borderTopWidth: 1,
                      borderColor: c.line,
                    },
                  ]}
                >
                  <FileText size={16} color={c.accent} style={{ marginTop: 2 }} />
                  <Text style={[s.body, { color: c.ink, flex: 1 }]}>{item}</Text>
                </View>
              ))}
            </View>
          ) : null}

          <View
            style={{
              backgroundColor: c.panel,
              borderColor: c.line,
              borderWidth: 1,
              borderRadius: 16,
              padding: 16,
              gap: 10,
            }}
          >
            <Text style={[s.label, { color: c.ink, fontSize: 17 }]}>Price reaction</Text>
            {reaction ? (
              <>
                <ChangeBadge change={reaction.changePct} size="lg" />
                <View style={[s.row, { justifyContent: 'space-between', flexWrap: 'wrap' }]}>
                  <Text style={[s.small, { color: c.muted, fontVariant: ['tabular-nums'] }]}>
                    Prior close ({formatShortDate(reaction.beforeDate)}):{' '}
                    <Text style={{ color: c.ink, fontWeight: '600' }}>
                      {formatChartValue(reaction.beforeClose)}
                    </Text>
                  </Text>
                  <Text style={[s.small, { color: c.muted, fontVariant: ['tabular-nums'] }]}>
                    Post close ({formatShortDate(reaction.afterDate)}):{' '}
                    <Text style={{ color: c.ink, fontWeight: '600' }}>
                      {formatChartValue(reaction.afterClose)}
                    </Text>
                  </Text>
                </View>
                <Text style={[s.small, { color: c.muted }]}>
                  {reaction.source} · Deterministic close-to-close move across filing date
                </Text>
              </>
            ) : (
              <View style={{ gap: 6 }}>
                <Text style={[s.small, { color: c.muted }]}>
                  Daily price reaction appears once {event.symbol}’s daily chart history is cached.
                </Text>
                {onOpenStock ? (
                  <View style={{ alignSelf: 'flex-start' }}>
                    <Link
                      label={`Open ${event.symbol} chart`}
                      onPress={() => onOpenStock(event.symbol)}
                    />
                  </View>
                ) : null}
              </View>
            )}
          </View>

          <View
            style={{
              backgroundColor: c.panel,
              borderColor: c.line,
              borderWidth: 1,
              borderRadius: 16,
              padding: 16,
              gap: 12,
            }}
          >
            <View style={[s.row, { justifyContent: 'space-between' }]}>
              <Text style={[s.label, { color: c.ink, fontSize: 17 }]}>
                Primary source & revisions
              </Text>
              <Text style={[s.small, { color: c.muted }]}>
                {revisions.length} {revisions.length === 1 ? 'filing' : 'filings'}
              </Text>
            </View>
            {revisions.map((rev, idx) => (
              <View
                key={rev.id}
                style={{
                  gap: 8,
                  paddingTop: idx === 0 ? 0 : 12,
                  borderTopWidth: idx === 0 ? 0 : 1,
                  borderColor: c.line,
                }}
              >
                <View style={[s.row, { justifyContent: 'space-between', flexWrap: 'wrap' }]}>
                  <Text style={[s.label, { color: c.ink }]}>
                    {idx === 0 ? 'Original' : `Amendment ${idx}`} · Form {rev.form}
                  </Text>
                  <Text style={[s.small, { color: c.muted, fontVariant: ['tabular-nums'] }]}>
                    {formatDateTime(rev.filedAt)}
                  </Text>
                </View>
                <Text style={[s.small, { color: c.muted, fontVariant: ['tabular-nums'] }]}>
                  Accession {rev.id}
                </Text>
                <View style={[s.row, { flexWrap: 'wrap', gap: 14 }]}>
                  <Pressable
                    accessibilityRole="link"
                    onPress={() => openUrl(rev.url)}
                    style={[s.row, { gap: 4, minHeight: 36 }]}
                  >
                    <Text style={{ color: c.accent, fontSize: 14.5, fontWeight: '600' }}>
                      Read document
                    </Text>
                    <ArrowUpRight size={15} color={c.accent} />
                  </Pressable>
                  {rev.indexUrl && rev.indexUrl !== rev.url ? (
                    <Pressable
                      accessibilityRole="link"
                      onPress={() => openUrl(rev.indexUrl)}
                      style={[s.row, { gap: 4, minHeight: 36 }]}
                    >
                      <Text style={{ color: c.muted, fontSize: 14.5, fontWeight: '600' }}>
                        SEC index
                      </Text>
                      <ArrowUpRight size={15} color={c.muted} />
                    </Pressable>
                  ) : null}
                </View>
              </View>
            ))}
          </View>

          {related.length > 0 && onSelectEvent ? (
            <View style={{ gap: 10 }}>
              <Text style={[s.label, { fontSize: 19, color: c.ink }]}>
                More {event.company} events
              </Text>
              {related.map((item) => (
                <Pressable
                  key={item.id}
                  accessibilityRole="button"
                  onPress={() => onSelectEvent(item)}
                  style={({ pressed }) => ({
                    backgroundColor: c.panel,
                    borderColor: c.line,
                    borderWidth: 1,
                    borderRadius: 14,
                    padding: 14,
                    gap: 4,
                    opacity: pressed ? 0.7 : 1,
                  })}
                >
                  <View style={[s.row, { justifyContent: 'space-between' }]}>
                    <Text style={[s.small, { color: c.accent, fontWeight: '600' }]}>
                      Form {item.form}
                    </Text>
                    <Text style={[s.small, { color: c.muted, fontVariant: ['tabular-nums'] }]}>
                      {formatShortDate(item.filedAt)}
                    </Text>
                  </View>
                  <Text style={[s.label, { color: c.ink, fontSize: 16 }]}>{item.title}</Text>
                </Pressable>
              ))}
            </View>
          ) : null}
          <AnalystPanel
            eventId={event.id}
            symbol={event.symbol}
            label={`${event.symbol} Form ${event.form}`}
          />
          <Discussion key={event.id} topic={eventTopic(event.id)} username={username} />
        </>
      ) : loading ? (
        <ActivityIndicator color={c.accent} />
      ) : null}

      {loading && event ? <ActivityIndicator color={c.accent} /> : null}
      {failed ? (
        <View style={{ gap: 8 }}>
          <Notice
            message={
              event
                ? 'Showing basic event details. Refresh to load revision history and price reaction.'
                : 'Event details are unavailable right now.'
            }
          />
          <View style={{ alignSelf: 'flex-start' }}>
            <Link label="Retry" onPress={() => reload((n) => n + 1)} />
          </View>
        </View>
      ) : null}
      {linkError ? <Notice message="Couldn’t open the SEC document." /> : null}
    </Screen>
  )
}
