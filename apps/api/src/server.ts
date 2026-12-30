import { createAnalyst } from './analyst.js'
import { createApi } from './app.js'
import { createCalendar, datesEntry } from './calendar.js'
import { config } from './config.js'
import { createCrypto } from './crypto.js'
import { createFeed } from './filings.js'
import { createMarket } from './market.js'
import { createMetrics } from './metrics.js'
import { createNews } from './news.js'
import { createQuant } from './quant/index.js'
import { createResearch } from './research.js'
import { createScreener } from './screener.js'
import { createShelf, dailyEntry, dailyFile, datesFile } from './shelf.js'

const {
  HOST,
  PORT,
  SEC_CONTACT_EMAIL,
  CG_API_KEY,
  TWEL_API_KEY,
  FINHUB_API_KEY,
  ALPHA_API_KEY,
  TIINGO_API_KEY,
  TINGO_API_KEY,
  GEMINI_API_KEY,
  gemini_api_key,
  GEMINI_MODEL,
  OPENAI_API_KEY,
  openai_api_key,
  OPENAI_MODEL,
  QUANT_AI_DAILY_CALLS,
  TIINGO_DEVICE_IP,
} = config(process.env)
const token = TIINGO_API_KEY || TINGO_API_KEY
const geminiKey = GEMINI_API_KEY || gemini_api_key
const openaiKey = OPENAI_API_KEY || openai_api_key
const preview = process.env.NODE_ENV !== 'production'
const market =
  preview && token && TIINGO_DEVICE_IP
    ? { device: TIINGO_DEVICE_IP, read: createMarket(token) }
    : undefined
const feed = SEC_CONTACT_EMAIL ? createFeed({ contact: SEC_CONTACT_EMAIL }) : undefined
const crypto = preview && CG_API_KEY ? createCrypto(CG_API_KEY) : undefined
const news = preview ? createNews(fetch, Date.now, FINHUB_API_KEY) : undefined
const research = preview
  ? createResearch(
      {
        alpha: ALPHA_API_KEY,
        twelve: TWEL_API_KEY,
        finn: FINHUB_API_KEY,
        contact: SEC_CONTACT_EMAIL,
      },
      fetch,
      Date.now,
      createShelf(dailyFile, dailyEntry),
    )
  : undefined
const metrics = createMetrics()
const ai = { geminiKey, geminiModel: GEMINI_MODEL, openaiKey, openaiModel: OPENAI_MODEL }
const analyst = preview
  ? createAnalyst({
      config: ai,
      research,
      feed,
      crypto,
      news,
      metrics,
    })
  : undefined
const screener = research ? createScreener({ research, feed }) : undefined
const calendar = research
  ? createCalendar({ research, shelf: createShelf(datesFile, datesEntry) })
  : undefined
const quant = preview
  ? createQuant({ say: console.log, ai, dailyCalls: QUANT_AI_DAILY_CALLS })
  : undefined
const api = createApi(
  feed,
  market,
  crypto,
  news,
  research,
  analyst,
  screener,
  metrics,
  quant,
  calendar,
)
await api.listen({ host: HOST, port: PORT })
// Only the server that owns the port may continue a paper run.
quant?.bot.begin()
quant?.follow.watch()
console.log('Ticker API listening on port', PORT)
if (preview) {
  console.log('Private market summary:', market ? 'one device enabled' : 'off')
  console.log(
    'Evidence analyst:',
    geminiKey ? 'gemini-fast' : openaiKey ? 'openai-fast' : 'deterministic-only',
  )
}
