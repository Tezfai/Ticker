/** Ticker's own grouping of the stocks it covers. It isn't an official classification. */
export const groups = {
  chips: { name: 'Chips', tech: true, stocks: ['NVDA', 'AMD', 'AVGO'] },
  bigTech: {
    name: 'Big tech & software',
    tech: true,
    stocks: ['AAPL', 'MSFT', 'GOOGL', 'AMZN', 'META', 'SHOP.TRT'],
  },
  media: { name: 'Streaming & media', tech: false, stocks: ['NFLX', 'DIS'] },
  banks: {
    name: 'Banks & insurance',
    tech: false,
    stocks: ['JPM', 'BRK.B', 'RY.TRT', 'TD.TRT'],
  },
  payments: { name: 'Payments', tech: false, stocks: ['V', 'MA'] },
  health: { name: 'Health', tech: false, stocks: ['JNJ', 'LLY'] },
  shopping: { name: 'Shops & drinks', tech: false, stocks: ['COST', 'WMT', 'KO'] },
  energy: {
    name: 'Energy & power',
    tech: false,
    stocks: ['XOM', 'NEE', 'ENB.TRT', 'CNQ.TRT'],
  },
  industry: { name: 'Cars, machines & rail', tech: false, stocks: ['TSLA', 'CAT', 'CNR.TRT'] },
  property: { name: 'Property', tech: false, stocks: ['PLD'] },
} as const
export type Group = keyof typeof groups

export function groupOf(symbol: string): Group | null {
  const found = Object.entries(groups).find(([, g]) =>
    (g.stocks as readonly string[]).includes(symbol),
  )
  return found ? (found[0] as Group) : null
}
export function isTech(symbol: string) {
  const group = groupOf(symbol)
  return group !== null && groups[group].tech
}
