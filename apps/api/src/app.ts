import Fastify from 'fastify'
import { z } from 'zod'
import type { AnalystService } from './analyst.js'
import { CryptoPaused, type CryptoSource } from './crypto.js'
import { eventReaction, type FeedSource, issuers } from './filings.js'
import { MarketCooldown, type PrivateMarket } from './market.js'
import type { NewsSource } from './news.js'
import { boards, instruments, type ResearchSource } from './research.js'

const researchQueryBody = z.object({
  question: z.string().trim().min(3).max(400),
  symbol: z.string().trim().max(24).optional(),
  assetId: z.string().trim().max(80).optional(),
  eventId: z.string().trim().max(30).optional(),
})

const factCheckBody = z.object({
  claim: z.string().trim().min(4).max(400),
  symbol: z.string().trim().max(24).optional(),
  assetId: z.string().trim().max(80).optional(),
  eventId: z.string().trim().max(30).optional(),
})

export function createApi(
  feed?: FeedSource,
  market?: PrivateMarket,
  crypto?: CryptoSource,
  news?: NewsSource,
  research?: ResearchSource,
  analyst?: AnalystService,
) {
  const api = Fastify()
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
  return api
}
