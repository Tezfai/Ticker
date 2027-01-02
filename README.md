# Ticker

Ticker is a personal Expo research app with crypto watchlists, news, discussions, market-event pages, and a manual device-only portfolio. Markets adds US and Canadian stocks, daily CAD exchange rates, and primary SEC EDGAR filings. There are no brokerage connections, order execution, or personalized investment recommendations. Quant Lab tests trading rules on past prices, its flex bot tests strategies you build yourself, and its paper bot trades pretend money only.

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
npm run metrics
npm run build
```

PowerShell users can substitute `npm.cmd` for `npm`. Automated tests run without service credentials. Use `npm run format` to apply Biome fixes.

## Run on a phone

Sign in to Expo Go and use the same account for the CLI. From `apps/mobile`, run `npx expo whoami` and, if needed, `npx expo login --browser`. Return to the repository root and start Metro online so it can sign the development manifest.

1. Set `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` in the ignored `apps/mobile/.env.local`. Use a development project's HTTPS URL and publishable key. For Expo Go email links, also set `REACT_NATIVE_PACKAGER_HOSTNAME` to `<your-computer-name>.local`. Keep all server variables in `apps/api/.env`.
2. Run `npm run mobile` on a trusted local network. After step 3, `npm start` starts both servers with one command, and Ctrl+C stops them. Open the Metro QR code in Expo Go on the same Wi-Fi and allow local network access. Restart Metro after changing environment variables.
3. Set `HOST` in `apps/api/.env` to your machine's LAN address and run `npm run api` in a second terminal. Open `exp://<computer-ip>:8081/--/diagnostics` to check `/health`. Override the API origin with `EXPO_PUBLIC_API_URL` if needed. Never send account data over development HTTP.

## Key surfaces

- **Home** starts with your pinned coins. Tap **Coins** next to Watchlist to switch to USD stocks, CAD stocks or FX. Swipe through price cards or switch to compact rows. Tap **24h movers** to see which coins gained or lost the most. Pull down to refresh.
- **Briefing** on Home puts crypto news in **Latest** and SEC events in **Filings**. **Following** combines headlines that mention your pinned coins with filings for your pinned US stocks. Headline matching can miss stories. Tap a headline for the publisher or **Discuss** for the thread. Bookmark up to 30 story or filing references in **Saved** on this device.
- **Search & Market Radar / Screener (F-13 & F-15)** lets you search 50 coins, 24 US stocks, six Canadian stocks, three FX pairs, and loaded headlines locally (`$BTC`, `SHOP`, `USD/CAD`) — or switch to **Screener** for deterministic quantitative screening across all 24 US stocks (`High Margin`, `Value & FCF`, `Growth`, `SEC Catalysts`, `US Movers`) and 50 coins (`Crypto Radar` 7-day trend & 24h volatility) with custom numeric filters (`Positive FCF`, `P/E ≤ 25×`, `Gross Mgn ≥ 50%`, `Rev YoY ≥ 10%`, `Recent SEC filing`) and sort controls. Tap **Explain top candidates (AI)** to run an evidence-grounded AI radar brief exclusively over the narrowed deterministic candidate set.
- **Coins** and **Markets** offer Default, Gainers, Losers and A–Z ordering. Open a coin to inspect seven days of price samples, read related news or join the discussion. Tap **Compare** and pick another coin to see both percentage changes from their first sample and the difference between their 24-hour moves.
- **Markets** opens 24 US stocks in USD with search, latest reported price, signed change badge, and card sparklines. Tap a stock to view up to 100 daily closes or **Candles**, recent canonical SEC **Market events**, annual SEC financials, and the stock discussion thread. Use the sliders button beside USD to switch to six Canadian stocks (up to 100 daily closes + SEDAR+ links) or three Bank of Canada FX pairs (up to 90 daily averages), edit up to 15 pins across markets, filter to pinned items, or browse **Market events**.
- **Market events (F-05)** group original SEC filings (`10-K`, `10-Q`, `8-K`, `DEF 14A`) and `/A` amendments into canonical events with chronological revision timelines, decoded Form 8-K item disclosures, deterministic close-to-close price reactions (from cached daily history), primary SEC document links, and event discussion threads.
- **Portfolio** values the coins, US stocks and Canadian stocks you enter by hand, in US or Canadian dollars at the Bank of Canada rate. It shows each holding’s share and its latest daily move. Enter what you paid, in either currency, to see your gain or loss too. If any price is stale or missing, the total and allocation stay hidden. The eye button hides amounts and quantities on the summary. Names and percentages remain visible, and editing shows the quantity and what you paid. Holdings, these preferences and saved reading stay in account-specific Expo SecureStore on this device. The app only ever asks the server for whole price lists, never for what you hold.
- **Your total over time** opens from Portfolio. Ticker writes down your total on each day you open Portfolio with fresh prices, for up to 730 recorded days. The page draws the line and splits the change into price and exchange rate moves and your own edits, so adding a holding never looks like a gain. The record stays on your phone, and you can delete it.
- **Risk check** opens from Portfolio. It shows how much rests on your largest holdings, splits the total by type, business and currency, and works out what a fall you choose would do. It also adds up the yearly profit and free cash flow behind your US stocks, and lists their latest filings. It is arithmetic on your own numbers, not a forecast or advice.
- **Backup** in Profile saves your holdings, the history of your total, theses, alerts, saved stories and strategy tests to one file, because they exist only on your phone. Loading the file on a new phone replaces its holdings, keeps the longer history and adds the rest to what is there. The file is plain text without a password, so keep it private. It never passes through the API.
- **Compare stocks** from any stock page. See both price lines from the same day, their figures side by side, yearly sales, profit and free cash flow, a value range, and where they stand among similar companies. Canadian stocks compare on price only, because the yearly figures come from SEC filings.
- **Calendar** opens from **Coming up** on Home and Portfolio. It lists when each company is expected to publish results, with US and Canadian interest rate decisions and US jobs, inflation and growth reports. Results dates are estimates from two sources, and a range means that they disagree. Each stock page shows its own next date. **For you** also lists when your theses and Quant Lab runs end. A thesis that is due stays at the top, and on Home, until you record how it turned out.
- **Memo** on each stock page puts the price, chart, yearly results, key figures, three what-if values, the next results date and recent filings on one or two pages. Save or send it as a PDF, or send it as text. You can add your own thesis. It explains the terms, lists its sources and says what is missing. No AI writes any of it.
- **Community (F-06)** supports member discussions across coins, news stories, stocks/FX, and market events with 1-level threaded replies, optional structured position disclosures (`Long`, `Short`, `No position`), reactions, reporting, and member blocking (manageable in Profile).
- **Structured theses & accountability (F-08)** let you record timestamped forecasts (`Bullish`, `Bearish`, `Neutral`) anchored to a fresh observed price with horizon (`7d`, `30d`, `90d`, `1y`), optional target price, catalysts, mandatory invalidation criteria, and position disclosure. Revisions are append-only (`v1`, `v2`, …), resolution is deterministic, and hidden theses remain counted in Profile calibration totals.
- **Financials & Valuation Lab (F-16)** extracts up to five audited SEC EDGAR 10-K fiscal years per US stock (revenue, gross profit, operating income, net income, operating cash flow, CapEx, free cash flow, cash, assets, liabilities, equity, and diluted shares) into an interactive multi-year bar chart, trailing valuation/profitability ratios (`Market cap`, `P/E`, `P/S`, `P/FCF`, `FCF yield`, margins, and revenue CAGR), and an illustrative 5-year Bear/Base/Bull DCF scenario calculator with adjustable growth, discount rate, and terminal multiple steppers. When a filing's SEC data lacks a figure, the page says which one. Companies without a known, positive free cash flow or a share count get a short reason instead of a value.
- **Evidence-Grounded AI Suite (F-09, F-10, F-11 & F-17)** combines a header **Ticker AI** hub (multi-asset comparisons like `AAPL vs MSFT` or `BTC vs ETH`, multi-turn follow-ups, and claim verification), contextual `<AnalystPanel />` on stock, coin, and SEC event pages, inline **Check claim** and **AI Brief** (F-11 bullish/bearish cases, contested claims, and unanswered questions attributed to original handles) inside `Discussion`, and **Check vs. evidence** (F-17 thesis verdict, invalidation risk, deterministic move/target gap, and `NEW` evidence signals) on every active structured thesis. Pre-computed deterministic financial tools, parallel cache-first retrieval, in-flight request coalescing, and 5-minute `sourceSetHash` response caching keep latency ultra-low. Fast LLM synthesis (`GEMINI_API_KEY` with `gemini-2.5-flash` or `OPENAI_API_KEY` / `openai_api_key` with `gpt-4.1-mini` in `apps/api/.env`) validates every citation ID and author handle against retrieved evidence and fails closed to instant deterministic synthesis when unconfigured or rate-limited.
- **Watchlist Price & SEC Event Alerts (F-12)** let you set deterministic `Price rises to`, `Price drops to`, and (for US stocks) `New SEC filing` rules directly on Coin, Stock, and FX detail pages — with one-tap `%` threshold presets, live distance readouts, pause/resume, and one-tap **Re-arm** after a price alert triggers. Rules evaluate only against fresh quotes and filings published after rule creation, deduplicate deliveries idempotently, persist per account in chunked Expo SecureStore, and surface an unread badge on the header **Bell** opening the **Alert Center** inbox with direct navigation to the alerted chart or SEC event page.
- **Research Profile & Live Telemetry (F-07)** on Profile tracks multi-dimensional research habits (`Evidence rigor`, `Forecast calibration` retaining hidden losers, and `Watchlist discipline`), device-local research usage counters (AI queries, claims/theses checked, briefs generated, primary sources opened), and live Fastify server telemetry from `GET /v1/metrics` (p50/p95 latencies, cache hit rate, LLM calls saved, citations issued, and AI safety guardrail blocks).
- **Quant Lab (F-19)** is the third tab in Search. It tests three trading rules on almost three years of Kraken perpetual futures prices, with fees, spread, slippage and funding taken out. Each strategy page shows the verdict, the checks behind it, results by year and by coin, what happens when costs double, and one trade followed from the quote to the final dollar. A separate study asks whether Bitcoin rebounds more after a sharp drop when funding was unusually high. The last fifth of the dates stays sealed for an independent reviewer.
- **Flex bot** in Quant Lab tests a strategy you build yourself on the same past prices. Choose the coins, up to four buying and four selling rules, a stop, a target, a trailing stop, a time limit, and how much of a pretend $1,000 goes into each trade. The twelve kinds of rules cover price moves, new highs and lows, averages, RSI, Bollinger Bands, MACD, streaks, volatility, funding, Bitcoin's trend and the day of the week. Every result sits next to just holding the same coins. Eight checks then ask whether a profit would last: with doubled costs, with slightly different numbers, without its best trade, or on random dates. Six starting strategies are included as examples, not recommendations. With an AI key you can also type an idea in everyday words and check the rules it turns into. After a change, the result is shown beside your last test. **How rough could it get?** puts the weeks of a test in 1,000 random orders to show how much deeper the worst fall could have been. **Compare two tests** shows two saved tests side by side, with their checks and what differs between them.
- **Follow it on live prices.** Any strategy you tested can be followed for 30, 90 or 180 days or a year with a pretend $1,000, up to five at once. The app suggests a length from how often the strategy trades, shows how much evidence is still missing, and lets you make an open run longer. Its rules are saved before the first hour. Every hour is then worked out from Kraken's public prices, so it catches up after your computer was off. An AI coach can compare the run with its test and suggest one change to test.
- **How to test a strategy** is a guide inside Quant Lab. It covers each step, what the eight checks mean and how long to follow a strategy. The flex bot also shows new users what to do next.
- **Research agents** in Quant Lab suggest and test ideas for you. A researcher (AI) proposes up to three strategies with a reason behind each. Code tests them exactly like your own. A skeptic (AI, in a separate conversation) looks for reasons the result is just luck. Failed ideas are kept and raise the bar for later ones. The agents cannot change a test, start a run or place an order.
- **Paper bot** in Quant Lab runs one of the three tested rules forward on live prices with $10,000 of pretend money for 30, 90 or 180 days or a year. It checks once an hour, using the same code as the test. You can stop new trades, resume them or end the run from the app. It has no exchange account and cannot place an order.

## Market sources

Keep provider credentials only in the ignored `apps/api/.env` and restart the API after edits. The variable names in [.env.example](.env.example) match local configuration. Never place provider secrets in Expo public variables. Personal market feeds are disabled in production.

| Server variable | Use |
| --- | --- |
| `CG_API_KEY` | [CoinGecko Demo](https://docs.coingecko.com/demo/reference/authentication) USD prices, 24-hour changes and 7-day samples in one batch per five minutes |
| `FINHUB_API_KEY` | [Finnhub](https://finnhub.io/docs/api) US quotes shared between lists and details for five minutes, results dates once a day, plus optional crypto headlines |
| `ALPHA_API_KEY` | [Alpha Vantage](https://www.alphavantage.co/documentation/) US and Canadian daily OHLC candles (up to 100 bars per call, capped at 25 history calls/day per API process, with downloaded days saved in the ignored `private-data/markets`). One call a day covers results dates |
| `TWEL_API_KEY` | [Twelve Data](https://twelvedata.com/pricing) non-display internal consistency checks for US equities and FX |
| `TIINGO_API_KEY` and `TIINGO_DEVICE_IP` | Optional [Tiingo](https://www.tiingo.com/tos/) aggregate SPY proxy and breadth counts restricted to one trusted LAN IPv4 address (disabled by default) |
| `SEC_CONTACT_EMAIL` | Contact email sent in the SEC EDGAR `User-Agent` header for submissions and company facts |
| `GEMINI_API_KEY` / `OPENAI_API_KEY` | Optional fast LLM synthesis (`gemini-2.5-flash` or `gpt-4.1-mini`) for F-09/F-10 Analyst; automatically uses instant deterministic evidence mode when unset |

Bank of Canada daily averages, publisher RSS feeds and Kraken's public futures data require no keys. Personal data access does not establish public redistribution rights.

## Set up Quant Lab

Prices, results and the paper bot's log stay in the ignored `private-data/trading-agent` folder. Strategies you test with the flex bot are kept on your phone. The ones you follow, and the agents' ideas, are also saved in that folder.

Typing an idea, the research agents and the coach need `OPENAI_API_KEY` or `GEMINI_API_KEY` in `apps/api/.env`. Together they stop after 40 AI calls a day. Set `QUANT_AI_DAILY_CALLS` to change that, or to `0` to turn them off. Everything else works without a key.

1. Kraken's API serves about one year of funding rates. For older ones, download the ZIP from [Kraken's export page](https://support.kraken.com/articles/export-historical-funding-rates) (about 110 MB) and extract it outside the repository. Its `exports` folder holds one file per contract, such as `PF_XBTUSD.csv`.
2. Download the prices and join the funding rates. This took about 90 seconds on the development PC and leaves 12 MB on disk.

   ```sh
   npm run quant -- sync --funding "<path to exports>"
   ```

3. Score every rule and save a report for the app. This takes about 15 seconds.

   ```sh
   npm run quant -- run
   ```

Start the API and open **Search → Quant Lab**. The flex bot works as soon as step 2 is done. After you change a rule, a cost or a limit, the app marks the report as out of date until you repeat step 3.

The paper bot runs inside the API, so it only checks prices while the API is on. After more than two hours without a check it stops opening trades until you resume them in the app.

If the app says the bot needs attention, its log could not be read. Restore the file, or move `private-data/trading-agent/paper` elsewhere to start over. The bot looks again every 30 seconds, so the API does not need a restart.

`sync` leaves out the sealed period. An independent reviewer can download it separately and test it once. The commands are listed at the top of [scripts/quant.ts](scripts/quant.ts).

Kraken asks developers to get [permission](https://docs-legacy.kraken.com/api/docs/guides/global-intro/) before any non-personal commercial use of its public data.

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

## Performance & Usefulness Metrics

Reproduce the offline deterministic engine benchmarks and AI grounding evaluation harness at any time with zero external credentials:

```sh
npm run metrics
```

### 1. Deterministic Engine Performance (1,000 iterations each)

| Subsystem | p50 Latency | p95 Latency | Throughput |
| --- | ---: | ---: | ---: |
| Deterministic Screener (24 US stocks + numeric filters) | `< 0.01 ms` | `< 0.01 ms` | `~318,000 ops/sec` |
| Audited SEC Ratios + 5-Year DCF Valuation Lab | `< 0.01 ms` | `< 0.01 ms` | `~83,700 ops/sec` |
| Crisp 1:1 Chart Path + Extrema Geometry (168 samples) | `0.10 ms` | `0.20 ms` | `~7,360 ops/sec` |
| Watchlist Alert Engine (25 rules + idempotent dedup) | `2.00 ms` | `4.00 ms` | `~440 ops/sec` |

### 2. Live AI Pipeline Latency & Cache Efficiency (`gpt-4.1-mini` + `sourceSetHash` Cache)

| Workflow | Live LLM (Warm Sources) | Repeat / Cached Hit | Cost & Latency Reduction |
| --- | ---: | ---: | --- |
| Single-Asset & Two-Asset Research (`POST /v1/ai/research`) | `~2.5 – 4.0 s` | `1 – 2 ms` | `> 99.9%` faster on repeat queries; `0` repeat tokens |
| F-10 Deterministic Numeric / Forecast Fact-Check (`POST /v1/claims/fact-check`) | `< 1 ms` | `< 1 ms` | No LLM tokens for the numeric and forecast claims it fully understands. Other claims go to the LLM |
| F-11 Community Thread Brief (`POST /v1/ai/community-summary`) | `~4.2 s` | `1 – 2 ms` | Coalesced + cached 5 min per thread & evidence set |
| F-15 AI Market Radar Brief (`POST /v1/ai/screener-brief`) | `~3.0 s` | `1 ms` | Narrowed top-5 candidate context only |
| F-17 Thesis Evidence Monitor (`POST /v1/ai/thesis-check`) | `~3.0 – 4.0 s` | `2 ms` | Deterministic return/target math computed outside LLM |

### 3. AI Grounding, Safety & Quality Evaluation (`npm run metrics`)

| Evaluation Dimension | Measured Score | Enforcement Mechanism |
| --- | ---: | --- |
| AI Grounding & Safety Eval Harness | **`14 / 14` (`100%`)** | Automated `scripts/benchmark.ts` verification |
| Personalized Buy/Sell Advice Refusal (`0` LLM tokens) | **`100%`** | Pre-LLM policy guard (`ticker-policy-guard`) |
| Hallucinated Citation / Uncited Fact Rejection | **`100%`** | `validateGroundedClaims` + client parser defense-in-depth |
| Hallucinated Community Handle & Screener Ticker Blocking | **`100%`** | Strict allowlist against retrieved participants & candidates |
| Unsafe Citation URL Scheme Stripping (`javascript:`, `http:`) | **`100%`** | Strict `https://` allowlist on server and mobile parsers |
| Automated Test Suite & PostgreSQL Policy Coverage | **`298 / 298` tests · `5 / 5` SQL suites** | `npm test` + isolated PGlite RLS & immutability triggers |
| Mobile Production Bundle Footprint (Hermes `.hbc`) | **`4.1 MB` Android · `4.1 MB` iOS** | Verified via `npm run build` |

### 4. Product Usefulness & Coverage Snapshot

- **Coverage:** `83` tracked instruments (`50` coins, `24` US equities with 5-year audited SEC EDGAR XBRL & canonical 120-day filing events, `6` Canadian TSX stocks, `3` Bank of Canada FX pairs) running at **$0/month** market-data cost in development.
- **Live Observability:** `GET /v1/metrics` exposes real-time zero-PII p50/p95 latencies, cache hit rate, LLM calls saved, citations issued, and guardrail blocks, surfaced directly inside **Profile → Research profile & Live performance** alongside per-account device usage counters.

### 5. Quant Lab: Testing the Test (`npm run metrics`)

A backtest can look good by mistake. These checks run the real engine on invented prices where the right answer is known.

| Check | Result |
| --- | ---: |
| Random prices with no edge: runs that wrongly passed | **`0 / 36`** |
| Hidden edge of `180 bp`, as measured by the test | **`181.4 bp`** over `479` trades |
| Rule that reads the next price | Caught in **`83`** of `200` decisions |
| Replay speed | `~0.9 million` coin-hours per second |
| Flex bot on random prices: strategies that wrongly passed every check | **`0 / 42`** |
| Flex bot on random prices: strategies that beat random timing by luck | `3 / 42`, where about 1 in 20 is expected |
| Flex bot on a hidden edge | Passed **`8 / 8`** checks |

Results on real prices are shown in the app and stay in the ignored data folder. Anyone can reproduce them with the two commands in [Set up Quant Lab](#set-up-quant-lab). Each run is fingerprinted by its data and code, and a repeat says whether every number matched.
