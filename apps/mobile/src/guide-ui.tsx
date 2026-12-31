import Check from 'lucide-react-native/icons/check'
import { Text, View } from 'react-native'
import { enoughDays, enoughTrades } from './agents'
import { Card, Fold, Section, StyledText } from './quant-parts'
import { Button, Heading, Link, Screen, s, useColors } from './ui'

/** A numbered step. A finished one shows a tick instead of its number. */
function Numbered({
  n,
  title,
  text,
  done = false,
  quiet = false,
}: {
  n: number
  title: string
  text?: string
  done?: boolean
  quiet?: boolean
}) {
  const c = useColors()
  return (
    <View
      accessible
      accessibilityLabel={`Step ${n}, ${title}${done ? ', done' : ''}${text ? `. ${text}` : ''}`}
      style={[s.row, { alignItems: 'flex-start', gap: 12 }]}
    >
      <View
        style={{
          width: 26,
          height: 26,
          borderRadius: 13,
          borderWidth: 1.5,
          borderColor: quiet ? c.line : c.accent,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {done ? (
          <Check size={15} color={c.accent} />
        ) : (
          <Text style={{ fontSize: 13, fontWeight: '600', color: quiet ? c.muted : c.accent }}>
            {n}
          </Text>
        )}
      </View>
      <View style={{ flex: 1, gap: 3, paddingTop: 2 }}>
        <Text style={[s.label, { color: quiet ? c.muted : c.ink }]}>{title}</Text>
        {text ? <StyledText>{text}</StyledText> : null}
      </View>
    </View>
  )
}

/** What to do first, second and third. It ticks itself off and then shrinks to one link. */
export function FirstSteps({
  tested,
  ideas,
  followed,
  typed,
  more,
}: {
  tested: boolean
  ideas: number
  followed: boolean
  /** Whether an idea can be typed in words here. */
  typed: boolean
  more: () => void
}) {
  const steps = [
    {
      title: 'Test an idea',
      text: typed
        ? 'Type one below in your own words, or tap an example. Then press “Test it on past prices”.'
        : 'Tap an example below, then press “Test it on past prices”.',
      done: tested,
    },
    {
      title: 'Change one thing and test again',
      text: 'Open a test, press “Change it and test again” and move one number. See whether more checks pass.',
      done: ideas > 1,
    },
    {
      title: 'Follow it on live prices',
      text: 'Open a test and scroll to “Try it on live prices”. Pick a length and press “Follow it”.',
      done: followed,
    },
  ]
  const next = steps.findIndex((x) => !x.done)
  if (next < 0) return <Link label="How to use this" onPress={more} />
  return (
    <Card>
      <StyledText as="title">How to start</StyledText>
      {steps.map((x, i) => (
        <Numbered
          key={x.title}
          n={i + 1}
          title={x.title}
          text={i === next ? x.text : undefined}
          done={x.done}
          quiet={i !== next && !x.done}
        />
      ))}
      <Link label="Read the full guide" onPress={more} />
    </Card>
  )
}

const steps = [
  {
    title: 'Start with an idea',
    text: 'Type it the way you’d say it, such as “buy Bitcoin when it drops 5% in a day, sell when I’m up 10%”. Say when to buy and when to sell. Examples work too.',
  },
  {
    title: 'Check the rules',
    text: 'Your idea becomes a list of rules. Tap any rule to change it. “Sell when” needs at least one rule or limit, otherwise it would never sell.',
  },
  {
    title: 'Test it on past prices',
    text: 'The test replays almost three years of real prices, hour by hour, with a pretend $1,000 and real trading costs.',
  },
  {
    title: 'Read the result from the top',
    text: 'First see whether it beat just holding the same coins. Then read the checks. A failed check tells you why the profit may not last.',
  },
  {
    title: 'Change one thing at a time',
    text: 'Then you know what made the difference. Trying many versions until one looks good is how luck fools people, so the bar rises with every new idea. “Compare two tests” shows two versions side by side.',
  },
  {
    title: 'Follow it on live prices',
    text: 'New prices are the fairest test, because nobody could have fitted the rules to them. It uses pretend money.',
  },
]

const checks = [
  ['Made money after costs', 'It still made a profit once fees and price gaps were paid.'],
  [
    'Beat holding the same amount',
    'It did better than keeping the same share of money in the same coins all the time.',
  ],
  ['Works without its best trade', 'One lucky trade didn’t make the whole profit.'],
  ['Made money in both halves', 'It worked early and late, not in one good stretch.'],
  ['Survives doubled costs', 'There is room for worse prices than the test assumed.'],
  ['Works with nearby settings', 'A 5% rule that only works at exactly 5% is probably luck.'],
  ['Better than random timing', 'It beat the same trades made on random dates.'],
  ['Enough trades to judge', `Fewer than ${enoughTrades} trades say very little.`],
] as const

const questions = [
  {
    q: 'Is any of this real money?',
    a: 'No. Prices are real and the money is pretend. Ticker has no exchange account and can’t place an order.',
  },
  {
    q: 'Does my computer have to stay on?',
    a: 'For tests, only while you use it. A strategy you follow catches up by itself after your computer was off. The paper bot is different: it checks prices live and misses the hours when the computer is off.',
  },
  {
    q: 'Why do most ideas fail?',
    a: 'Because easy profits get used up, and costs eat small ones. A failed test is a useful answer. It cost you nothing.',
  },
  {
    q: 'It passed every check. Now what?',
    a: 'Follow it on live prices for a few months. Passing describes the past and doesn’t promise anything.',
  },
  {
    q: 'What is the difference between the bots?',
    a: 'The flex bot tests your own ideas. The research agents suggest ideas for you. The paper bot runs one of the lab’s three fixed strategies live, with strict loss limits.',
  },
  {
    q: 'Can I change a strategy while I follow it?',
    a: 'No, or its result would mean nothing. Test the change as a new idea and follow that one too. You can make a run longer or stop it at any time.',
  },
]

export function GuidePage({ back, start }: { back: () => void; start: () => void }) {
  return (
    <Screen back={back} action={<Button label="Try an idea" onPress={start} />}>
      <Heading
        title="How to test a strategy"
        note="A strategy is a set of rules for when to buy and when to sell. Here you can find out whether one would have worked."
      />
      <Section title="Step by step">
        <View style={{ gap: 18 }}>
          {steps.map((x, i) => (
            <Numbered key={x.title} n={i + 1} title={x.title} text={x.text} />
          ))}
        </View>
      </Section>
      <Section title="How long to follow it">
        <StyledText as="body">
          One good month proves nothing. Wait for at least {enoughTrades} finished trades and{' '}
          {enoughDays} days, so it has seen more than one kind of market.
        </StyledText>
        <StyledText>
          A strategy that trades often can get there in {enoughDays} days. One that trades twice a
          month would need about four years, so its live result can only be a hint. The app works
          out the time for you and suggests a length.
        </StyledText>
      </Section>
      <Section title="What the checks mean" note="A strategy should pass all eight. Most don’t.">
        <View style={{ gap: 14 }}>
          {checks.map(([title, text]) => (
            <View key={title} accessible style={{ gap: 3 }}>
              <StyledText as="body">{title}</StyledText>
              <StyledText>{text}</StyledText>
            </View>
          ))}
        </View>
      </Section>
      <Section title="Questions">
        <View style={{ gap: 14 }}>
          {questions.map((x) => (
            <Fold key={x.q} title={x.q}>
              <StyledText as="body">{x.a}</StyledText>
            </Fold>
          ))}
        </View>
      </Section>
      <StyledText>Nothing here is investment advice.</StyledText>
    </Screen>
  )
}
