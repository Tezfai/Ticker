export type Story = {
  id: string
  title: string
  source: 'CoinDesk' | 'Cointelegraph' | 'InvestingLive'
  url: string
  publishedAt: string
}
const sources = {
  CoinDesk: 'https://www.coindesk.com',
  Cointelegraph: 'https://cointelegraph.com',
  InvestingLive: 'https://investinglive.com',
}
export function parseNews(input: unknown, now: number) {
  const data = input as {
    items: Story[]
    unavailable: string[]
    checkedAt: string
    viaFinnhub?: boolean
  }
  if (
    !Array.isArray(data?.items) ||
    data.items.length > 120 ||
    !Array.isArray(data.unavailable) ||
    !Number.isFinite(Date.parse(data.checkedAt))
  )
    throw new Error()
  const items = data.items.filter((s) => {
    try {
      const url = new URL(s.url)
      return (
        Object.hasOwn(sources, s.source) &&
        url.origin === sources[s.source] &&
        !url.username &&
        !url.password &&
        /^[a-f0-9]{64}$/.test(s.id) &&
        typeof s.title === 'string' &&
        s.title.length > 0 &&
        s.title.length <= 350 &&
        Date.parse(s.publishedAt) <= now + 60000
      )
    } catch {
      return false
    }
  })
  if (!items.length) throw new Error()
  return {
    items,
    partial: data.unavailable.length > 0,
    checkedAt: data.checkedAt,
    viaFinnhub: data.viaFinnhub === true,
  }
}
