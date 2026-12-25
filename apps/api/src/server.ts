import { createApi } from './app.js'
import { config } from './config.js'
import { createCrypto } from './crypto.js'
import { createFeed } from './filings.js'
import { createMarket } from './market.js'
import { createNews } from './news.js'
import { createResearch } from './research.js'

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
  TIINGO_DEVICE_IP,
} = config(process.env)
const token = TIINGO_API_KEY || TINGO_API_KEY
const preview = process.env.NODE_ENV !== 'production'
const market =
  preview && token && TIINGO_DEVICE_IP
    ? { device: TIINGO_DEVICE_IP, read: createMarket(token) }
    : undefined
const feed = SEC_CONTACT_EMAIL ? createFeed({ contact: SEC_CONTACT_EMAIL }) : undefined
const api = createApi(
  feed,
  market,
  preview && CG_API_KEY ? createCrypto(CG_API_KEY) : undefined,
  preview ? createNews(fetch, Date.now, FINHUB_API_KEY) : undefined,
  preview
    ? createResearch({
        alpha: ALPHA_API_KEY,
        twelve: TWEL_API_KEY,
        finn: FINHUB_API_KEY,
        contact: SEC_CONTACT_EMAIL,
      })
    : undefined,
)
await api.listen({ host: HOST, port: PORT })
console.log('Ticker API listening on port', PORT)
if (preview) console.log('Private market summary:', market ? 'one device enabled' : 'off')
