import ChevronRight from 'lucide-react-native/icons/chevron-right'
import { useState } from 'react'
import { ActivityIndicator, Pressable, Text, View } from 'react-native'
import { formatShortDate } from './chart'
import { changeColor } from './colors'
import { changeText } from './crypto'
import { formatCents, kindOf, labelOf, shareText } from './holdings'
import type { PortfolioHandle } from './portfolio-ui'
import { Card, Choice, Facts, Section, Stepper, StyledText } from './quant-parts'
import {
  applyShock,
  basket,
  concentration,
  heldFilings,
  nextStep,
  type Shock,
  type Split,
  shocksFor,
  shockText,
  splitBy,
} from './risk'
import { useStockFigures } from './screener-ui'
import { Heading, Notice, Screen, s, useColors } from './ui'

const splits = [
  { key: 'type', label: 'Type' },
  { key: 'group', label: 'Business' },
  { key: 'currency', label: 'Currency' },
] as const

export function RiskPage({
  book,
  attempt,
  back,
  refresh,
  openEvent,
}: {
  book: PortfolioHandle
  attempt: number
  back: () => void
  refresh: () => void
  openEvent: (id: string) => void
}) {
  const c = useColors()
  const { lines, missing } = book.valued
  const stocks = book.held.some((id) => kindOf(id) === 'USD')
  const figures = useStockFigures(attempt, stocks)
  const [split, setSplit] = useState<Split>('type')
  const rows = figures.data?.stocks ?? []
  const filings = heldFilings(
    book.held.map((id) => ({ id })),
    rows,
  ).slice(0, 5)
  const gathering = figures.loading || !!figures.data?.warming
  return (
    <Screen back={back} onRefresh={refresh} refreshing={book.loading || figures.loading}>
      <Heading
        title="Risk check"
        note="What your total rests on, and what would move it. These are facts about your own numbers, not advice."
      />
      {!lines.length ? (
        book.loading ? (
          <ActivityIndicator color={c.accent} />
        ) : (
          <Notice
            message={
              missing.length
                ? `No fresh price for ${missing.map((id) => labelOf(id).symbol).join(', ')}. Refresh to try again.`
                : 'The exchange rate is missing. Refresh to try again.'
            }
          />
        )
      ) : (
        <>
          <Card>
            {concentration(lines).map((fact, i) => (
              <StyledText key={fact} as={i ? 'quiet' : 'body'}>
                {fact}
              </StyledText>
            ))}
          </Card>
          <Section title="Where it sits">
            <Choice options={splits} value={split} onChange={setSplit} />
            <Shares rows={splitBy(lines, split)} />
            {split === 'currency' ? (
              <StyledText>
                Coins count as US dollars, because Ticker prices them that way.
              </StyledText>
            ) : split === 'group' ? (
              <StyledText>Ticker sorts stocks into these groups itself.</StyledText>
            ) : null}
          </Section>
          <WhatIf book={book} />
          {stocks ? (
            <Basket book={book} rows={rows} gathering={gathering} note={figures.note} />
          ) : null}
        </>
      )}
      {filings.length ? (
        <Section title="Latest company filings" note="From the US stocks you hold.">
          <View>
            {filings.map((x) => (
              <Pressable
                key={x.id}
                accessibilityRole="button"
                accessibilityHint="Opens the filing"
                onPress={() => openEvent(x.id)}
                style={({ pressed }) => [
                  s.row,
                  {
                    minHeight: 60,
                    borderTopWidth: 1,
                    borderColor: c.line,
                    opacity: pressed ? 0.65 : 1,
                  },
                ]}
              >
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={[s.label, { color: c.ink }]}>{x.company}</Text>
                  <Text style={[s.small, { color: c.muted }]}>
                    Form {x.form} · {formatShortDate(x.at)}
                  </Text>
                </View>
                <ChevronRight size={17} color={c.muted} />
              </Pressable>
            ))}
          </View>
        </Section>
      ) : null}
    </Screen>
  )
}

/** Shares of one whole, so a single color and a common scale from 0 to 100%. */
function Shares({ rows }: { rows: ReturnType<typeof splitBy> }) {
  const c = useColors()
  return (
    <View style={{ gap: 14 }}>
      {rows.map(({ name, tenths, cents }) => (
        <View
          key={name}
          accessible
          accessibilityLabel={`${name}, ${shareText(tenths, cents)}`}
          style={{ gap: 7 }}
        >
          <View style={[s.row, { justifyContent: 'space-between' }]}>
            <Text style={[s.small, { color: c.ink, flex: 1 }]}>{name}</Text>
            <Text
              style={[s.small, { color: c.ink, fontWeight: '600', fontVariant: ['tabular-nums'] }]}
            >
              {shareText(tenths, cents)}
            </Text>
          </View>
          <View style={{ height: 8, borderRadius: 4, backgroundColor: c.line }}>
            <View
              style={{
                height: 8,
                borderRadius: 4,
                minWidth: 3,
                width: `${tenths / 10}%`,
                backgroundColor: c.accent,
              }}
            />
          </View>
        </View>
      ))}
    </View>
  )
}

function WhatIf({ book }: { book: PortfolioHandle }) {
  const c = useColors()
  const { masked, show, valued } = book
  const { lines, total } = valued
  const shocks = shocksFor(lines, show)
  const [picked, pick] = useState<Shock>()
  const shock = shocks.find((x) => x.key === picked?.key) ?? shocks[0]
  const [step, setStep] = useState<number>()
  if (!shock || total === null) return null
  const pct = step ?? shock.start
  const { moves, change, after, pct: result } = applyShock(lines, shock.key, pct, show)
  const whole = Number(total)
  const [down, up] = [nextStep(pct, -5), nextStep(pct, 5)]
  return (
    <Section title="What if…" note="Pick something, then choose how far it moves.">
      <View style={[s.row, { flexWrap: 'wrap', gap: 8 }]}>
        {shocks.map((x) => {
          const active = x.key === shock.key
          return (
            <Pressable
              key={x.key}
              accessibilityRole="radio"
              accessibilityState={{ checked: active }}
              onPress={() => {
                pick(x)
                setStep(undefined)
              }}
              style={{
                minHeight: 44,
                paddingHorizontal: 14,
                justifyContent: 'center',
                borderRadius: 13,
                borderWidth: 1,
                borderColor: active ? c.accent : c.line,
                backgroundColor: active ? c.tint : c.panel,
              }}
            >
              <Text style={[s.label, { color: active ? c.accent : c.ink }]}>{x.chip}</Text>
            </Pressable>
          )
        })}
      </View>
      <Card>
        <Stepper
          label="Size of the move"
          text={`${pct > 0 ? '+' : ''}${pct}%`}
          down={down === null ? undefined : () => setStep(down)}
          up={up === null ? undefined : () => setStep(up)}
        />
        <View accessibilityLiveRegion="polite" style={{ gap: 5 }}>
          <StyledText>{shockText(shock, pct)}. Your total would change by</StyledText>
          <Text style={[s.title, { color: changeColor(result, c), fontVariant: ['tabular-nums'] }]}>
            {changeText(result)}
          </Text>
          {masked ? null : (
            <StyledText as="body">
              {formatCents(total)} would become{' '}
              {formatCents(BigInt(Math.max(0, Math.round(after))))}
            </StyledText>
          )}
        </View>
        {moves.length > 1 ? (
          <View style={{ borderTopWidth: 1, borderColor: c.line, paddingTop: 12, gap: 8 }}>
            <StyledText>Where that comes from</StyledText>
            {moves.slice(0, 4).map((x) => (
              <View key={x.id} style={[s.row, { justifyContent: 'space-between' }]}>
                <Text style={[s.small, { color: c.ink }]}>{labelOf(x.id).symbol}</Text>
                <Text style={[s.small, { color: c.ink, fontVariant: ['tabular-nums'] }]}>
                  {changeText((x.cents / whole) * 100)}
                </Text>
              </View>
            ))}
            {moves.length > 4 ? (
              <View style={[s.row, { justifyContent: 'space-between' }]}>
                <Text style={[s.small, { color: c.ink }]}>{moves.length - 4} more</Text>
                <Text style={[s.small, { color: c.ink, fontVariant: ['tabular-nums'] }]}>
                  {changeText(
                    ((change - moves.slice(0, 4).reduce((sum, x) => sum + x.cents, 0)) / whole) *
                      100,
                  )}
                </Text>
              </View>
            ) : null}
          </View>
        ) : null}
      </Card>
      <StyledText>
        This is arithmetic, not a forecast. Everything else stays still here, while real prices
        often fall together.
      </StyledText>
    </Section>
  )
}

function Basket({
  book,
  rows,
  gathering,
  note,
}: {
  book: PortfolioHandle
  rows: Parameters<typeof basket>[1]
  gathering: boolean
  note: string
}) {
  const c = useColors()
  const x = basket(book.valued.lines, rows)
  const empty = x.pe === null && !x.losing && x.fcfYieldPct === null
  const without = (ids: string[]) =>
    ids.length ? `Without ${ids.map((id) => labelOf(id).symbol).join(', ')}` : 'All your US stocks'
  return (
    <Section title="Your US stocks as one company" note="From each company’s last yearly report.">
      {empty ? (
        gathering ? (
          <ActivityIndicator color={c.accent} />
        ) : (
          <StyledText>{note || 'Their yearly figures are unavailable right now.'}</StyledText>
        )
      ) : (
        <>
          <Facts
            items={[
              {
                label: 'Price to earnings',
                value: x.pe !== null ? `${x.pe.toFixed(1)}×` : x.losing ? 'Loss' : '—',
                sub: without(x.peWithout),
              },
              {
                label: 'Free cash flow yield',
                value: x.fcfYieldPct === null ? '—' : `${x.fcfYieldPct.toFixed(2)}%`,
                sub: without(x.fcfWithout),
              },
            ]}
          />
          <StyledText>
            {x.pe !== null
              ? `You pay about $${x.pe.toFixed(0)} for each $1 of yearly profit. `
              : ''}
            {x.fcfYieldPct !== null && x.fcfYieldPct > 0
              ? `Each $100 of these stocks brought in about $${x.fcfYieldPct.toFixed(2)} of spare cash in the year.`
              : ''}
            {gathering ? ' Still gathering figures.' : ''}
          </StyledText>
        </>
      )}
    </Section>
  )
}
