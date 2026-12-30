import Fastify, { type FastifyReply } from 'fastify'
import { z } from 'zod'
import type { AnalystService } from './analyst.js'
import type { CalendarService } from './calendar.js'
import { CryptoPaused, type CryptoSource } from './crypto.js'
import { eventReaction, type FeedSource, issuers } from './filings.js'
import { MarketCooldown, type PrivateMarket } from './market.js'
import { createMetrics, type MetricsService } from './metrics.js'
import type { NewsSource } from './news.js'
import { Busy } from './quant/appraise.js'
import { Refused, runDays } from './quant/bot.js'
import { strategy } from './quant/flex.js'
import { followDays } from './quant/follow.js'
import type { QuantService } from './quant/index.js'
import { boards, instruments, type ResearchSource } from './research.js'
import type { ScreenerService } from './screener.js'

const researchQueryBody = z.object({
  question: z.string().trim().min(3).max(400),
  symbol: z.string().trim().max(24).optional(),
  assetId: z.string().trim().max(80).optional(),
  eventId: z.string().trim().max(30).optional(),
  history: z
    .array(
      z.object({
        question: z.string().trim().min(1).max(200),
        summary: z.string().trim().min(1).max(300),
      }),
    )
    .max(4)
    .optional(),
})

const factCheckBody = z.object({
  claim: z.string().trim().min(4).max(400),
  symbol: z.string().trim().max(24).optional(),
  assetId: z.string().trim().max(80).optional(),
  eventId: z.string().trim().max(30).optional(),
})

const communitySummaryBody = z.object({
  symbol: z.string().trim().max(24).optional(),
  assetId: z.string().trim().max(80).optional(),
  eventId: z.string().trim().max(30).optional(),
  comments: z
    .array(
      z.object({
        id: z.number().int().positive(),
        username: z.string().trim().min(1).max(40),
        body: z.string().trim().min(1).max(800),
        disclosure: z.enum(['long', 'short', 'none', 'undisclosed']).optional(),
        ups: z.number().int().min(0).optional(),
        downs: z.number().int().min(0).optional(),
      }),
    )
    .min(1)
    .max(25),
})

const thesisCheckBody = z.object({
  assetKind: z.enum(['coin', 'USD', 'CAD', 'FX']),
  assetId: z.string().trim().min(1).max(80),
  symbol: z.string().trim().min(1).max(24),
  direction: z.enum(['bullish', 'bearish', 'neutral']),
  summary: z.string().trim().min(5).max(500),
  invalidation: z.string().trim().min(3).max(300),
  catalysts: z.string().trim().max(300).optional(),
  entryPrice: z.number().finite().positive(),
  targetPrice: z.number().finite().positive().nullable().optional(),
  createdAt: z.string().trim().min(10).max(40),
})

const screenerBriefBody = z.object({
  screenTitle: z.string().trim().min(2).max(80),
  criteria: z.string().trim().min(2).max(220),
  candidates: z
    .array(
      z.object({
        symbol: z.string().trim().min(1).max(20),
        name: z.string().trim().min(1).max(80),
        assetKind: z.enum(['USD', 'coin']),
        price: z.string().trim().min(1).max(30),
        changePct: z.string().trim().max(20).optional(),
        metrics: z
          .array(
            z.object({
              label: z.string().trim().min(1).max(40),
              value: z.string().trim().min(1).max(40),
            }),
          )
          .max(5),
        asOf: z.string().trim().max(40).optional(),
        url: z.string().trim().max(240).optional(),
      }),
    )
    .min(1)
    .max(6),
})

const paperCommand = z.union([
  z.strictObject({
    action: z.literal('start'),
    rule: z.enum(['breakout', 'rebound', 'shorts']),
    days: z.literal(runDays),
  }),
  z.strictObject({ action: z.enum(['stop', 'allow', 'resume', 'end']) }),
])

const flexTest = z.strictObject({
  strategy,
  /** Different ideas tried so far on this phone. The bar for luck rises with it. */
  ideas: z.number().int().min(1).max(100000),
})

const ideaText = z.strictObject({ text: z.string().trim().min(8).max(500) })

const deskCommand = z.strictObject({
  topic: z.string().trim().max(200).default(''),
  ideas: z.number().int().min(0).max(100000),
})

const runId = z.string().regex(/^\d{4}-\d\d-\d\d-\d+$/)
const followCommand = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('start'),
    name: z.string().trim().min(1).max(40),
    strategy,
    ideas: z.number().int().min(1).max(100000),
    days: z.literal(followDays),
  }),
  z.strictObject({ action: z.literal('extend'), id: runId, days: z.literal(followDays) }),
  z.strictObject({ action: z.literal('stop'), id: runId }),
])
const coachCommand = z.strictObject({ id: runId })

/** This computer or its home network. Reads the socket, because headers can be forged. */
export const isNearby = (address = '') =>
  /^(?:::ffff:)?(?:127\.|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)|^::1$|^f[cd]|^fe80:/i.test(
    address,
  )

export function createApi(
  feed?: FeedSource,
  market?: PrivateMarket,
  crypto?: CryptoSource,
  news?: NewsSource,
  research?: ResearchSource,
  analyst?: AnalystService,
  screener?: ScreenerService,
  metrics: MetricsService = createMetrics(),
  quant?: QuantService,
  calendar?: CalendarService,
) {
  const api = Fastify()
  const requestStarts = new WeakMap<object, number>()
  api.addHook('onRequest', async (request) => {
    requestStarts.set(request, performance.now())
  })
  api.addHook('onResponse', async (request, reply) => {
    const start = requestStarts.get(request)
    const durationMs = start !== undefined ? performance.now() - start : 0
    const pattern = request.routeOptions?.url || request.url.split('?')[0]
    metrics.recordHttp(`${request.method} ${pattern}`, reply.statusCode, durationMs)
  })
  api.get('/v1/metrics', async (_request, reply) => {
    reply.header('Cache-Control', 'private, no-store')
    return metrics.snapshot()
  })
  api.get<{ Params: { market: string } }>('/v1/markets/:market', async (request, reply) => {
    reply.header('Cache-Control', 'private, no-store')
    const board = boards.find((name) => name === request.params.market)
    if (!research || !board) return reply.code(404).send({ error: 'unsupported' })
    try {
      const result = await research.list(board)
      if (result.rows.length) return result
    } catch {
      // Keep vendor responses and credentials out of client errors.
    }
    return reply.code(503).send({ error: 'market_unavailable' })
  })
  api.get<{ Params: { symbol: string } }>('/v1/research/:symbol', async (request, reply) => {
    reply.header('Cache-Control', 'private, no-store')
    if (!research || !instruments.includes(request.params.symbol))
      return reply.code(404).send({ error: 'unsupported' })
    try {
      return await research(request.params.symbol)
    } catch {
      return reply.code(503).send({ error: 'unavailable' })
    }
  })
  api.get('/v1/news', async (_request, reply) => {
    reply.header('Cache-Control', 'private, no-store')
    if (!news) return reply.code(404).send({ error: 'news_disabled' })
    try {
      return await news()
    } catch {
      return reply.code(503).send({ error: 'news_unavailable' })
    }
  })
  api.get('/health', async () => ({ service: 'ticker-api', status: 'ok' }))
  api.get('/v1/crypto', async (_request, reply) => {
    reply.header('Cache-Control', 'private, no-store')
    if (!crypto) return reply.code(404).send({ error: 'crypto_disabled' })
    try {
      return await crypto()
    } catch (error) {
      if (error instanceof CryptoPaused)
        return reply
          .code(429)
          .header('Retry-After', String(error.seconds))
          .send({ error: 'crypto_paused' })
      return reply.code(503).send({ error: 'crypto_unavailable' })
    }
  })
  api.get('/v1/market', async (request, reply) => {
    reply.header('Cache-Control', 'private, no-store')
    // Direct connections on the owner's trusted LAN only. Never trust forwarding headers.
    if (!market || request.raw.socket.remoteAddress !== market.device)
      return reply.code(404).send({ error: 'market_disabled' })
    try {
      return await market.read()
    } catch (error) {
      if (error instanceof MarketCooldown)
        return reply
          .code(429)
          .header('Retry-After', String(error.seconds))
          .send({ error: 'market_cooldown' })
      return reply.code(503).send({ error: 'market_unavailable' })
    }
  })
  api.get('/v1/feed', async (_request, reply) => {
    if (!feed) return reply.code(503).send({ error: 'feed_unconfigured' })
    try {
      return await feed()
    } catch {
      return reply.code(503).send({ error: 'feed_unavailable' })
    }
  })
  api.get<{ Params: { symbol: string } }>(
    '/v1/securities/:symbol/events',
    async (request, reply) => {
      reply.header('Cache-Control', 'private, no-store')
      if (!feed) return reply.code(503).send({ error: 'feed_unconfigured' })
      const known = issuers.find((i) => i.symbol === request.params.symbol)
      if (!known) return reply.code(404).send({ error: 'unsupported' })
      try {
        return await feed.bySymbol(known.symbol)
      } catch {
        return reply.code(503).send({ error: 'feed_unavailable' })
      }
    },
  )
  api.get<{ Params: { id: string } }>('/v1/events/:id', async (request, reply) => {
    reply.header('Cache-Control', 'private, no-store')
    if (!feed) return reply.code(503).send({ error: 'feed_unconfigured' })
    if (!/^\d{10}-\d{2}-\d{6}$/.test(request.params.id))
      return reply.code(404).send({ error: 'not_found' })
    try {
      const found = await feed.byId(request.params.id)
      if (!found) return reply.code(404).send({ error: 'not_found' })
      const history = research ? await research.cachedHistory(found.event.symbol) : null
      const reaction = history ? eventReaction(found.event.filedAt, history) : null
      return { ...found, reaction }
    } catch {
      return reply.code(503).send({ error: 'feed_unavailable' })
    }
  })
  api.post('/v1/ai/research', async (request, reply) => {
    reply.header('Cache-Control', 'private, no-store')
    if (!analyst) return reply.code(404).send({ error: 'analyst_disabled' })
    const parsed = researchQueryBody.safeParse(request.body)
    if (!parsed.success) return reply.code(400).send({ error: 'invalid_request' })
    try {
      return await analyst.askResearch(parsed.data)
    } catch {
      return reply.code(503).send({ error: 'analyst_unavailable' })
    }
  })
  api.post('/v1/claims/fact-check', async (request, reply) => {
    reply.header('Cache-Control', 'private, no-store')
    if (!analyst) return reply.code(404).send({ error: 'analyst_disabled' })
    const parsed = factCheckBody.safeParse(request.body)
    if (!parsed.success) return reply.code(400).send({ error: 'invalid_request' })
    try {
      return await analyst.factCheck(parsed.data)
    } catch {
      return reply.code(503).send({ error: 'analyst_unavailable' })
    }
  })
  api.post('/v1/ai/community-summary', async (request, reply) => {
    reply.header('Cache-Control', 'private, no-store')
    if (!analyst) return reply.code(404).send({ error: 'analyst_disabled' })
    const parsed = communitySummaryBody.safeParse(request.body)
    if (!parsed.success) return reply.code(400).send({ error: 'invalid_request' })
    try {
      return await analyst.summarizeCommunity(parsed.data)
    } catch {
      return reply.code(503).send({ error: 'analyst_unavailable' })
    }
  })
  api.post('/v1/ai/thesis-check', async (request, reply) => {
    reply.header('Cache-Control', 'private, no-store')
    if (!analyst) return reply.code(404).send({ error: 'analyst_disabled' })
    const parsed = thesisCheckBody.safeParse(request.body)
    if (!parsed.success) return reply.code(400).send({ error: 'invalid_request' })
    try {
      return await analyst.checkThesis(parsed.data)
    } catch {
      return reply.code(503).send({ error: 'analyst_unavailable' })
    }
  })
  api.get('/v1/quant', async (_request, reply) => {
    reply.header('Cache-Control', 'private, no-store')
    if (!quant) return reply.code(404).send({ error: 'quant_disabled' })
    try {
      return quant.research()
    } catch {
      return reply.code(503).send({ error: 'quant_unavailable' })
    }
  })
  api.get('/v1/quant/bot', async (_request, reply) => {
    reply.header('Cache-Control', 'private, no-store')
    if (!quant) return reply.code(404).send({ error: 'quant_disabled' })
    try {
      return await quant.bot.view()
    } catch {
      return reply.code(503).send({ error: 'quant_unavailable' })
    }
  })
  api.post('/v1/quant/bot', async (request, reply) => {
    reply.header('Cache-Control', 'private, no-store')
    if (!quant || !isNearby(request.raw.socket.remoteAddress))
      return reply.code(404).send({ error: 'quant_disabled' })
    const parsed = paperCommand.safeParse(request.body)
    if (!parsed.success) return reply.code(400).send({ error: 'invalid_request' })
    try {
      await quant.bot.command(parsed.data)
      return await quant.bot.view()
    } catch (error) {
      if (error instanceof Refused)
        return reply.code(409).send({ error: 'refused', message: error.message })
      return reply.code(503).send({ error: 'quant_unavailable' })
    }
  })
  api.get('/v1/quant/flex', async (_request, reply) => {
    reply.header('Cache-Control', 'private, no-store')
    if (!quant) return reply.code(404).send({ error: 'quant_disabled' })
    try {
      return { ...quant.flex.info(), ai: quant.assistant.ready }
    } catch {
      return reply.code(503).send({ error: 'quant_unavailable' })
    }
  })
  api.post('/v1/quant/flex', async (request, reply) => {
    reply.header('Cache-Control', 'private, no-store')
    if (!quant || !isNearby(request.raw.socket.remoteAddress))
      return reply.code(404).send({ error: 'quant_disabled' })
    const parsed = flexTest.safeParse(request.body)
    if (!parsed.success) return reply.code(400).send({ error: 'invalid_request' })
    try {
      return await quant.flex.test(parsed.data.strategy, parsed.data.ideas)
    } catch (error) {
      if (error instanceof Refused)
        return reply.code(409).send({ error: 'refused', message: error.message })
      if (error instanceof Busy) return reply.code(429).send({ error: 'busy' })
      return reply.code(503).send({ error: 'quant_unavailable' })
    }
  })
  /** Reads and changes answer alike: a refusal says why, and a fault gives nothing away. */
  const lab = async (reply: FastifyReply, work: (quant: QuantService) => unknown) => {
    reply.header('Cache-Control', 'private, no-store')
    if (!quant) return reply.code(404).send({ error: 'quant_disabled' })
    try {
      return await work(quant)
    } catch (error) {
      if (error instanceof Refused)
        return reply.code(409).send({ error: 'refused', message: error.message })
      if (error instanceof Busy) return reply.code(429).send({ error: 'busy' })
      return reply.code(503).send({ error: 'quant_unavailable' })
    }
  }
  /** The same for a change, which only this computer or its home network may ask for. */
  const change = <T>(
    path: string,
    body: z.ZodType<T>,
    work: (quant: QuantService, body: T) => unknown,
  ) =>
    api.post(path, async (request, reply) => {
      if (!isNearby(request.raw.socket.remoteAddress))
        return reply.code(404).send({ error: 'quant_disabled' })
      const parsed = body.safeParse(request.body)
      if (!parsed.success) return reply.code(400).send({ error: 'invalid_request' })
      return lab(reply, (quant) => work(quant, parsed.data))
    })
  /** Each followed strategy with the coach's last word on it. */
  const followed = async (q: QuantService) => {
    const { runs, ...rest } = await q.follow.view()
    return {
      ...rest,
      coach: q.assistant.ready,
      runs: runs.map((r) => ({ ...r, review: q.coach.latest(r.id) })),
    }
  }
  api.get('/v1/quant/agents', (_request, reply) => lab(reply, (q) => q.desk.view()))
  change('/v1/quant/agents', deskCommand, (q, x) => q.desk.start(x.topic, x.ideas))
  change('/v1/quant/draft', ideaText, (q, x) => q.assistant.draft(x.text))
  api.get('/v1/quant/follow', (_request, reply) => lab(reply, followed))
  change('/v1/quant/follow', followCommand, async (q, x) => {
    if (x.action === 'start') await q.follow.start(x)
    else if (x.action === 'extend') await q.follow.extend(x.id, x.days)
    else await q.follow.stop(x.id)
    return followed(q)
  })
  change('/v1/quant/coach', coachCommand, async (q, x) => {
    await q.coach.review(x.id)
    return followed(q)
  })
  // Always the whole calendar, so that no request says which stocks a reader follows.
  api.get('/v1/calendar', async (_request, reply) => {
    reply.header('Cache-Control', 'private, no-store')
    if (!calendar) return reply.code(404).send({ error: 'calendar_disabled' })
    return calendar()
  })
  api.get('/v1/screener', async (_request, reply) => {
    reply.header('Cache-Control', 'private, no-store')
    if (!screener) return reply.code(404).send({ error: 'screener_disabled' })
    try {
      return await screener.snapshot()
    } catch {
      return reply.code(503).send({ error: 'screener_unavailable' })
    }
  })
  api.post('/v1/ai/screener-brief', async (request, reply) => {
    reply.header('Cache-Control', 'private, no-store')
    if (!analyst) return reply.code(404).send({ error: 'analyst_disabled' })
    const parsed = screenerBriefBody.safeParse(request.body)
    if (!parsed.success) return reply.code(400).send({ error: 'invalid_request' })
    try {
      return await analyst.explainScreener(parsed.data)
    } catch {
      return reply.code(503).send({ error: 'analyst_unavailable' })
    }
  })
  return api
}
