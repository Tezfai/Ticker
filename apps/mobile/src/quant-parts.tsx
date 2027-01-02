import ChevronDown from 'lucide-react-native/icons/chevron-down'
import ChevronUp from 'lucide-react-native/icons/chevron-up'
import CircleCheck from 'lucide-react-native/icons/circle-check'
import CircleX from 'lucide-react-native/icons/circle-x'
import Hourglass from 'lucide-react-native/icons/hourglass'
import Minus from 'lucide-react-native/icons/minus'
import Plus from 'lucide-react-native/icons/plus'
import { type ReactNode, useState } from 'react'
import { Pressable, Text, useWindowDimensions, View } from 'react-native'
import { changeColor } from './colors'
import { usd, type Verdict, verdicts } from './quant'
import { s, useColors } from './ui'

// Layout shared by the Quant Lab, paper bot and flex bot screens.

/** Small muted text unless `as` asks for something louder. */
export function StyledText({
  as = 'quiet',
  children,
}: {
  as?: 'quiet' | 'body' | 'title' | 'headline'
  children: ReactNode
}) {
  const c = useColors()
  const looks = {
    quiet: [s.small, { color: c.muted }],
    body: [s.body, { color: c.ink }],
    title: [s.label, { color: c.ink, flex: 1, fontSize: 17 }],
    headline: { color: c.ink, fontSize: 23, fontWeight: '600', letterSpacing: -0.5 },
  } as const
  const heading = as === 'title' || as === 'headline'
  return (
    <Text accessibilityRole={heading ? 'header' : undefined} style={looks[as]}>
      {children}
    </Text>
  )
}

export function Card({
  children,
  onPress,
  hint,
}: {
  children: ReactNode
  onPress?: () => void
  hint?: string
}) {
  const c = useColors()
  const look = {
    backgroundColor: c.panel,
    borderColor: c.line,
    borderWidth: 1,
    borderRadius: 18,
    padding: 16,
    gap: 12,
  }
  if (!onPress) return <View style={look}>{children}</View>
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityHint={hint}
      onPress={onPress}
      style={({ pressed }) => [look, { opacity: pressed ? 0.72 : 1 }]}
    >
      {children}
    </Pressable>
  )
}

export function Section({
  title,
  note,
  children,
}: {
  title: string
  note?: string
  children: ReactNode
}) {
  const c = useColors()
  return (
    <View style={{ gap: 12 }}>
      <View style={{ gap: 4 }}>
        <Text
          accessibilityRole="header"
          style={{ color: c.ink, fontSize: 21, letterSpacing: -0.45, fontWeight: '600' }}
        >
          {title}
        </Text>
        {note ? <Text style={[s.small, { color: c.muted }]}>{note}</Text> : null}
      </View>
      {children}
    </View>
  )
}

/** Closed by default. The note gives the main fact, so opening it is optional. */
export function Fold({
  title,
  note,
  children,
}: {
  title: string
  note?: string
  children: ReactNode
}) {
  const c = useColors()
  const [open, setOpen] = useState(false)
  const Icon = open ? ChevronUp : ChevronDown
  return (
    <View style={{ borderTopWidth: 1, borderColor: c.line, paddingTop: 14, gap: 14 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen(!open)}
        style={({ pressed }) => [s.row, { minHeight: 44, opacity: pressed ? 0.65 : 1 }]}
      >
        <View style={{ flex: 1, gap: 3 }}>
          <Text style={[s.label, { color: c.ink, fontSize: 17 }]}>{title}</Text>
          {note ? <Text style={[s.small, { color: c.muted }]}>{note}</Text> : null}
        </View>
        <Icon size={18} color={c.muted} />
      </Pressable>
      {open ? children : null}
    </View>
  )
}

const icons = { rejected: CircleX, blocked: Hourglass, accepted: CircleCheck }

export function VerdictLabel({ verdict }: { verdict: Verdict }) {
  const c = useColors()
  const Icon = icons[verdict]
  // A rejected idea is a normal result, so it stays quiet instead of looking like an error.
  const color = verdict === 'rejected' ? c.muted : c.accent
  return (
    <View style={[s.row, { gap: 5 }]}>
      <Icon size={16} color={color} />
      <Text style={[s.small, { color, fontWeight: '600' }]}>{verdicts[verdict]}</Text>
    </View>
  )
}

export function Mark({ passed }: { passed: boolean }) {
  const c = useColors()
  const Icon = passed ? CircleCheck : CircleX
  return (
    <Icon
      size={19}
      color={passed ? c.accent : c.loss}
      accessibilityLabel={passed ? 'Passed' : 'Failed'}
    />
  )
}

export type Fact = { label: string; value: string; sub?: string; tone?: number }

/** Two columns of single numbers. `tone` colors a value by its sign. */
export function Facts({ items }: { items: Fact[] }) {
  const c = useColors()
  return (
    <View
      style={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        justifyContent: 'space-between',
        rowGap: 8,
      }}
    >
      {items.map(({ label, value, sub, tone }) => (
        <View
          key={label}
          accessible
          accessibilityLabel={`${label}, ${value}${sub ? ` ${sub}` : ''}`}
          style={{
            width: '48.6%',
            backgroundColor: c.panel,
            borderColor: c.line,
            borderWidth: 1,
            borderRadius: 14,
            padding: 12,
            gap: 3,
          }}
        >
          <Text style={{ fontSize: 13, color: c.muted }}>{label}</Text>
          <Text
            style={{
              fontSize: 19,
              fontWeight: '600',
              letterSpacing: -0.4,
              color: tone === undefined ? c.ink : changeColor(tone, c),
            }}
          >
            {value}
          </Text>
          {sub ? <Text style={{ fontSize: 13, color: c.muted }}>{sub}</Text> : null}
        </View>
      ))}
    </View>
  )
}

export type Cell = { text: string; tone?: number }

export function Table({
  head,
  rows,
  width = 62,
}: {
  head: string[]
  rows: { label: string; cells: Cell[] }[]
  /** Width of each number column. */
  width?: number
}) {
  const c = useColors()
  const row = { flexDirection: 'row', gap: 6, paddingVertical: 9 } as const
  return (
    <View>
      <View style={row}>
        {head.map((label, i) => (
          <Text
            key={label}
            style={{
              fontSize: 13,
              color: c.muted,
              ...(i ? { width, textAlign: 'right' } : { flex: 1 }),
            }}
          >
            {label}
          </Text>
        ))}
      </View>
      {rows.map(({ label, cells }) => (
        <View
          key={[label, ...cells.map((x) => x.text)].join()}
          accessible
          accessibilityLabel={`${label}, ${cells.map((x, i) => `${head[i + 1]} ${x.text}`).join(', ')}`}
          style={[row, { borderTopWidth: 1, borderColor: c.line }]}
        >
          <Text style={[s.small, { flex: 1, color: c.ink }]}>{label}</Text>
          {cells.map(({ text, tone }, i) => (
            <Text
              key={head[i + 1]}
              style={[
                s.small,
                {
                  width,
                  textAlign: 'right',
                  color: tone === undefined ? c.ink : changeColor(tone, c),
                  fontVariant: ['tabular-nums'],
                },
              ]}
            >
              {text}
            </Text>
          ))}
        </View>
      ))}
    </View>
  )
}

/** Gains to the right of a shared zero line, losses to the left. */
export function Bars({ rows }: { rows: { label: string; value: number; text: string }[] }) {
  const c = useColors()
  const low = Math.min(0, ...rows.map((x) => x.value))
  const high = Math.max(0, ...rows.map((x) => x.value))
  const place = (n: number) => ((n - low) / (high - low || 1)) * 100
  return (
    <View style={{ gap: 9 }}>
      {rows.map(({ label, value, text }) => (
        <View
          key={label}
          accessible
          accessibilityLabel={`${label}, ${text}`}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}
        >
          <Text style={[s.small, { width: 52, color: c.ink }]}>{label}</Text>
          <View style={{ flex: 1, height: 16, justifyContent: 'center' }}>
            <View
              style={{
                position: 'absolute',
                left: `${place(0)}%`,
                width: 1,
                height: 25,
                top: -4.5,
                backgroundColor: c.line,
              }}
            />
            <View
              style={{
                marginLeft: `${place(Math.min(0, value))}%`,
                width: `${place(Math.max(0, value)) - place(Math.min(0, value))}%`,
                minWidth: value ? 2 : 0,
                height: 10,
                borderTopRightRadius: value > 0 ? 4 : 0,
                borderBottomRightRadius: value > 0 ? 4 : 0,
                borderTopLeftRadius: value < 0 ? 4 : 0,
                borderBottomLeftRadius: value < 0 ? 4 : 0,
                backgroundColor: changeColor(value, c),
              }}
            />
          </View>
          <Text
            style={[
              s.small,
              { minWidth: 62, textAlign: 'right', color: c.ink, fontVariant: ['tabular-nums'] },
            ]}
          >
            {text}
          </Text>
        </View>
      ))}
    </View>
  )
}

/** A best estimate and its likely range against zero. Crossing zero means the sign is unsettled. */
export function RangeBar({
  low,
  value,
  high,
  format,
}: {
  low: number
  value: number
  high: number
  format: (n: number) => string
}) {
  const c = useColors()
  const from = Math.min(low, 0)
  const span = Math.max(high, 0) - from || 1
  // Leave room at both ends so the dot and the zero line are never cut off.
  const place = (n: number) => 4 + ((n - from) / span) * 92
  return (
    <View
      accessible
      accessibilityLabel={`Best estimate ${format(value)}, likely between ${format(low)} and ${format(high)}`}
      style={{ gap: 6 }}
    >
      <View style={{ height: 18 }}>
        <Text
          style={{
            position: 'absolute',
            left: `${place(0)}%`,
            width: 40,
            marginLeft: -20,
            textAlign: 'center',
            fontSize: 13,
            color: c.muted,
          }}
        >
          0%
        </Text>
      </View>
      <View style={{ height: 26 }}>
        <View
          style={{
            position: 'absolute',
            top: 13,
            left: 0,
            right: 0,
            height: 1,
            backgroundColor: c.line,
          }}
        />
        <View
          style={{
            position: 'absolute',
            top: 10.5,
            height: 6,
            borderRadius: 3,
            left: `${place(low)}%`,
            width: `${place(high) - place(low)}%`,
            backgroundColor: c.muted,
          }}
        />
        <View
          style={{
            position: 'absolute',
            top: 0,
            height: 26,
            width: 2,
            marginLeft: -1,
            left: `${place(0)}%`,
            backgroundColor: c.ink,
          }}
        />
        <View
          style={{
            position: 'absolute',
            top: 6.5,
            width: 14,
            height: 14,
            marginLeft: -7,
            borderRadius: 7,
            borderWidth: 2,
            left: `${place(value)}%`,
            borderColor: c.panel,
            backgroundColor: c.accent,
          }}
        />
      </View>
      <View style={{ height: 20 }}>
        <Text style={[s.small, { color: c.muted, position: 'absolute', left: 0 }]}>
          {format(low)}
        </Text>
        <Text style={[s.small, { color: c.muted, position: 'absolute', right: 0 }]}>
          {format(high)}
        </Text>
      </View>
    </View>
  )
}

/** A segmented choice, drawn like the app's other switches. */
export function Choice<T extends string | number>({
  options,
  value,
  onChange,
}: {
  options: readonly { key: T; label: string }[]
  value: T
  onChange: (key: T) => void
}) {
  const c = useColors()
  // With larger text, equal widths would cut a long label. Each then takes its own width and wraps.
  const large = useWindowDimensions().fontScale > 1.15
  return (
    <View
      style={[
        s.row,
        {
          gap: 4,
          flexWrap: large ? 'wrap' : 'nowrap',
          backgroundColor: c.panel,
          padding: 3,
          borderRadius: 14,
          borderWidth: 1,
          borderColor: c.line,
        },
      ]}
    >
      {options.map(({ key, label }) => (
        <Pressable
          key={key}
          accessibilityRole="radio"
          accessibilityState={{ checked: key === value }}
          onPress={() => onChange(key)}
          style={{
            ...(large ? { flexGrow: 1, paddingHorizontal: 10 } : { flex: 1 }),
            minHeight: 44,
            borderRadius: 11,
            justifyContent: 'center',
            alignItems: 'center',
            backgroundColor: key === value ? c.bg : 'transparent',
            borderWidth: 1,
            borderColor: key === value ? c.line : 'transparent',
          }}
        >
          <Text style={[s.label, { color: key === value ? c.ink : c.muted }]}>{label}</Text>
        </Pressable>
      ))}
    </View>
  )
}

/** One line of a list, with an amount at the side and details below. */
export function Row({
  title,
  side,
  tone,
  lines,
}: {
  title: string
  side?: string
  tone?: number
  lines: string[]
}) {
  const c = useColors()
  return (
    <View style={{ borderTopWidth: 1, borderColor: c.line, paddingVertical: 12, gap: 3 }}>
      <View style={[s.row, { justifyContent: 'space-between' }]}>
        <Text style={[s.label, { color: c.ink, flex: 1 }]}>{title}</Text>
        {side ? (
          <Text
            style={[
              s.label,
              { color: tone === undefined ? c.ink : changeColor(tone, c) },
              { fontVariant: ['tabular-nums'] },
            ]}
          >
            {side}
          </Text>
        ) : null}
      </View>
      {lines.map((line) => (
        <StyledText key={line}>{line}</StyledText>
      ))}
    </View>
  )
}

export function Money({ rows, cents = false }: { rows: [string, number][]; cents?: boolean }) {
  return (
    <Table
      head={['', 'Dollars']}
      width={90}
      rows={rows.map(([label, value]) => ({
        label,
        cells: [{ text: usd(value, { signed: true, cents }), tone: value }],
      }))}
    />
  )
}

/** What had to be true, what was found, and whether it passed. */
export function Checks({
  items,
}: {
  items: { label: string; need: string; got: string; passed: boolean }[]
}) {
  const c = useColors()
  return (
    <View>
      {items.map(({ label, need, got, passed }) => (
        <View
          key={label}
          style={[
            s.row,
            {
              alignItems: 'flex-start',
              borderTopWidth: 1,
              borderColor: c.line,
              paddingVertical: 12,
            },
          ]}
        >
          <Mark passed={passed} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={[s.label, { color: c.ink }]}>{label}</Text>
            <StyledText>{need}</StyledText>
          </View>
          <Text style={[s.small, { maxWidth: '36%', textAlign: 'right', color: c.ink }]}>
            {got}
          </Text>
        </View>
      ))}
    </View>
  )
}

/** Moves through a fixed list of values. A screen reader can swipe up and down instead. */
export function Stepper({
  label,
  text,
  quiet = false,
  down,
  up,
}: {
  label: string
  text: string
  /** Hide a label that is already shown above it. Screen readers still hear it. */
  quiet?: boolean
  /** Left out at the end of the list. */
  down?: () => void
  up?: () => void
}) {
  const c = useColors()
  const buttons = [
    { Icon: Minus, act: down },
    { Icon: Plus, act: up },
  ]
  return (
    <View
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityValue={{ text }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={({ nativeEvent }) =>
        nativeEvent.actionName === 'increment' ? up?.() : down?.()
      }
      style={s.row}
    >
      <View style={{ flex: 1, gap: 2 }}>
        {quiet ? null : <StyledText>{label}</StyledText>}
        <Text
          style={[
            quiet ? s.small : s.label,
            { color: quiet ? c.muted : c.ink, fontVariant: ['tabular-nums'] },
          ]}
        >
          {text}
        </Text>
      </View>
      {buttons.map(({ Icon, act }, i) => (
        <Pressable
          key={i ? 'up' : 'down'}
          accessibilityLabel={`${i ? 'Increase' : 'Decrease'} ${label}`}
          disabled={!act}
          onPress={act}
          style={({ pressed }) => ({
            width: 48,
            height: 44,
            borderRadius: 12,
            borderWidth: 1,
            borderColor: c.line,
            backgroundColor: c.bg,
            alignItems: 'center',
            justifyContent: 'center',
            opacity: act ? (pressed ? 0.6 : 1) : 0.35,
          })}
        >
          <Icon size={17} color={c.ink} />
        </Pressable>
      ))}
    </View>
  )
}
