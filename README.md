# Ticker

Ticker is a personal Expo research app with crypto watchlists, news, discussions, market-event pages, and a manual device-only portfolio. Markets adds US and Canadian stocks, daily CAD exchange rates, and primary SEC EDGAR filings. There are no brokerage connections, order execution, or personalized investment recommendations.

## Check the local environment

Use Git, Node.js 22.13+ on the 22.x line, and npm 10+. Run from the repository root.

```sh
git status --short --branch
node --version
npm --version
npm ci --ignore-scripts
npm run lint
npm run typecheck
npm test
npm run build
```

PowerShell users can substitute `npm.cmd` for `npm`. Automated tests run without service credentials. Use `npm run format` to apply Biome fixes.

## Run on a phone

Sign in to Expo Go and use the same account for the CLI. From `apps/mobile`, run `npx expo whoami` and, if needed, `npx expo login --browser`. Return to the repository root and start Metro online so it can sign the development manifest.

1. Set `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` in the ignored `apps/mobile/.env.local`. Use a development project's HTTPS URL and publishable key. For Expo Go email links, also set `REACT_NATIVE_PACKAGER_HOSTNAME` to `<your-computer-name>.local`. Keep all server variables in `apps/api/.env`.
2. Run `npm run mobile` on a trusted local network. Open the Metro QR code in Expo Go on the same Wi-Fi and allow local network access. Restart Metro after changing environment variables.
3. Set `HOST` in `apps/api/.env` to your machine's LAN address and run `npm run api` in a second terminal. Open `exp://<computer-ip>:8081/--/diagnostics` to check `/health`. Override the API origin with `EXPO_PUBLIC_API_URL` if needed. Never send account data over development HTTP.

## Key surfaces

- **Home** starts with your pinned coins. Tap **Coins** next to Watchlist to switch to USD stocks, CAD stocks or FX. Swipe through price cards or switch to compact rows. Tap **24h movers** to see which coins gained or lost the most. Pull down to refresh.
- **Briefing** on Home puts crypto news in **Latest** and SEC events in **Filings**. **Following** combines headlines that mention your pinned coins with filings for your pinned US stocks. Headline matching can miss stories. Tap a headline for the publisher or **Discuss** for the thread. Bookmark up to 30 story or filing references in **Saved** on this device.
- **Search & Market Radar / Screener (F-13 & F-15)** lets you search 50 coins, 24 US stocks, six Canadian stocks, three FX pairs, and loaded headlines locally (`$BTC`, `SHOP`, `USD/CAD`) — or switch to **Screener & Radar** for deterministic quantitative screening across all 24 US stocks (`High Margin`, `Value & FCF`, `Growth`, `SEC Catalysts`, `US Movers`) and 50 coins (`Crypto Radar` 7-day trend & 24h volatility) with custom numeric filters (`Positive FCF`, `P/E ≤ 25×`, `Gross Mgn ≥ 50%`, `Rev YoY ≥ 10%`, `Recent SEC filing`) and sort controls. Tap **Explain top candidates (AI)** to run an evidence-grounded AI radar brief exclusively over the narrowed deterministic candidate set.
- **Coins** and **Markets** offer Default, Gainers, Losers and A–Z ordering. Open a coin to inspect seven days of price samples, read related news or join the discussion. Tap **Compare** and pick another coin to see both percentage changes from their first sample and the difference between their 24-hour moves.
- **Markets** opens 24 US stocks in USD with search, latest reported price, signed change badge, and card sparklines. Tap a stock to view up to 100 daily closes or **Candles**, recent canonical SEC **Market events**, annual SEC financials, and the stock discussion thread. Use the sliders button beside USD to switch to six Canadian stocks (up to 100 daily closes + SEDAR+ links) or three Bank of Canada FX pairs (up to 90 daily averages), edit up to 15 pins across markets, filter to pinned items, or browse **Market events**.
- **Market events (F-05)** group original SEC filings (`10-K`, `10-Q`, `8-K`, `DEF 14A`) and `/A` amendments into canonical events with chronological revision timelines, decoded Form 8-K item disclosures, deterministic close-to-close price reactions (from cached daily history), primary SEC document links, and event discussion threads.
- **Portfolio** values manually entered crypto holdings in USD and shows each coin’s share. If any price is stale or missing, the total and allocation stay hidden. The eye button hides amounts and quantities on the summary. Names and percentages remain visible, and editing shows the quantity. Holdings, this preference and saved reading stay in account-specific Expo SecureStore on this device.
- **Community (F-06)** supports member discussions across coins, news stories, stocks/FX, and market events with 1-level threaded replies, optional structured position disclosures (`Long`, `Short`, `No position`), reactions, reporting, and member blocking (manageable in Profile).
- **Structured theses & accountability (F-08)** let you record timestamped forecasts (`Bullish`, `Bearish`, `Neutral`) anchored to a fresh observed price with horizon (`7d`, `30d`, `90d`, `1y`), optional target price, catalysts, mandatory invalidation criteria, and position disclosure. Revisions are append-only (`v1`, `v2`, …), resolution is deterministic, and hidden theses remain counted in Profile calibration totals.
- **Financials & Valuation Lab (F-16)** extracts up to five audited SEC EDGAR 10-K fiscal years per US stock (revenue, gross profit, operating income, net income, operating cash flow, CapEx, free cash flow, cash, assets, liabilities, equity, and diluted shares) into an interactive multi-year bar chart, trailing valuation/profitability ratios (`Market cap`, `P/E`, `P/S`, `P/FCF`, `FCF yield`, margins, and revenue CAGR), and an illustrative 5-year Bear/Base/Bull DCF scenario calculator with adjustable growth, discount rate, and terminal multiple steppers.
- **Evidence-Grounded AI Suite (F-09, F-10, F-11 & F-17)** combines a header **Ticker AI** hub (multi-asset comparisons like `AAPL vs MSFT` or `BTC vs ETH`, multi-turn follow-ups, and claim verification), contextual `<AnalystPanel />` on stock, coin, and SEC event pages, inline **Check claim** and **AI Brief** (F-11 bullish/bearish cases, contested claims, and unanswered questions attributed to original handles) inside `Discussion`, and **Check vs. evidence** (F-17 thesis verdict, invalidation risk, deterministic move/target gap, and `NEW` evidence signals) on every active structured thesis. Pre-computed deterministic financial tools, parallel cache-first retrieval, in-flight request coalescing, and 5-minute `sourceSetHash` response caching keep latency ultra-low. Fast LLM synthesis (`GEMINI_API_KEY` with `gemini-2.5-flash` or `OPENAI_API_KEY` / `openai_api_key` with `gpt-4.1-mini` in `apps/api/.env`) validates every citation ID and author handle against retrieved evidence and fails closed to instant deterministic synthesis when unconfigured or rate-limited.
- **Watchlist Price & SEC Event Alerts (F-12)** let you set deterministic `Price rises to`, `Price drops to`, and (for US stocks) `New SEC filing` rules directly on Coin, Stock, and FX detail pages — with one-tap `%` threshold presets, live distance readouts, pause/resume, and one-tap **Re-arm** after a price alert triggers. Rules evaluate only against fresh quotes and filings published after rule creation, deduplicate deliveries idempotently, persist per account in chunked Expo SecureStore, and surface an unread badge on the header **Bell** opening the **Alert Center** inbox with direct navigation to the alerted chart or SEC event page.

## Market sources

Keep provider credentials only in the ignored `apps/api/.env` and restart the API after edits. The variable names in [.env.example](.env.example) match local configuration. Never place provider secrets in Expo public variables. Personal market feeds are disabled in production.

| Server variable | Use |
| --- | --- |
| `CG_API_KEY` | [CoinGecko Demo](https://docs.coingecko.com/demo/reference/authentication) USD prices, 24-hour changes and 7-day samples in one batch per five minutes |
| `FINHUB_API_KEY` | [Finnhub](https://finnhub.io/docs/api) US quotes shared between lists and details for five minutes, plus optional crypto headlines |
| `ALPHA_API_KEY` | [Alpha Vantage](https://www.alphavantage.co/documentation/) US and Canadian daily OHLC candles (up to 100 bars per call, capped at 25 history calls/day per API process) |
| `TWEL_API_KEY` | [Twelve Data](https://twelvedata.com/pricing) non-display internal consistency checks for US equities and FX |
| `TIINGO_API_KEY` and `TIINGO_DEVICE_IP` | Optional [Tiingo](https://www.tiingo.com/tos/) aggregate SPY proxy and breadth counts restricted to one trusted LAN IPv4 address (disabled by default) |
| `SEC_CONTACT_EMAIL` | Contact email sent in the SEC EDGAR `User-Agent` header for submissions and company facts |
| `GEMINI_API_KEY` / `OPENAI_API_KEY` | Optional fast LLM synthesis (`gemini-2.5-flash` or `gpt-4.1-mini`) for F-09/F-10 Analyst; automatically uses instant deterministic evidence mode when unset |

Bank of Canada daily averages and publisher RSS feeds require no keys. Personal data access does not establish public redistribution rights.

## Configure Supabase for development

1. Apply the migrations under `supabase/migrations/` (`20261223192500_identity.sql`, `20261224001200_crypto_community.sql`, `20261225001500_community_f06.sql`, `20261225013000_theses_f08.sql`, and `20261225033000_alerts_f12.sql`) to your own development Supabase project after reviewing `--dry-run` output. Never run the SQL test fixtures in `supabase/tests/` against a hosted project.
2. Enable Supabase email sign-up with confirmation. For code mode, configure custom SMTP (such as Resend with a sending-only API key), install both templates ([Confirm signup](supabase/templates/confirmation.html) and [Reset password](supabase/templates/recovery.html)), and set `EXPO_PUBLIC_AUTH_EMAIL_MODE=code`.
3. For link mode (`EXPO_PUBLIC_AUTH_EMAIL_MODE=link`), add exact app return URLs in Supabase Auth → URL Configuration (`ticker://auth/email` for native builds and `exp://<your-computer-name>.local:8081/--/auth/email` for Expo Go; Supabase rejects non-loopback raw IP addresses).
4. Optional OAuth sign-in requires configuring provider credentials and `ticker://auth/callback` in Supabase alongside an Expo development build.

## Check Supabase separately

Set `SUPABASE_URL` (and optionally `SUPABASE_PUBLISHABLE_KEY`) in the ignored `apps/api/.env` and run `npm run check:cloud` to verify reachability and read-only Auth settings without creating a session or supplying secret/service-role keys.

## Documentation

| Guide | Contents |
| --- | --- |
| [Architecture](ARCHITECTURE.md) | Implemented system boundaries, APIs, database policies, and data flows |
| [Design](DESIGN.md) | Visual system, chart styling, color thresholds, and accessibility rules |
| [Testing](TESTING.md) | Automated checks, isolated PostgreSQL policy tests, and device verification |
