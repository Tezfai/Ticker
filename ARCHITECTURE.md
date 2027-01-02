# Architecture

## Overview

The private npm workspace contains two TypeScript apps (`apps/mobile`, `apps/api`), a shared JSON catalog (`packages/catalog`), and Supabase SQL migrations and tests (`supabase/`). Expo Router in `apps/mobile` starts at the session gate. A development-only `/diagnostics` route checks Fastify's `GET /health` in `apps/api`.

The API workspace validates local configuration with Zod. A separate command (`npm run check:cloud`) probes Supabase public key discovery or reads Auth settings. No account data passes through local HTTP.

## Identity and onboarding (F-01)

The mobile client talks directly to Supabase over HTTPS using a publishable key and the user's session. Supabase Auth manages email verification, password recovery, and optional OAuth with PKCE. Expo SecureStore holds chunked session fragments, the PKCE verifier, and a pointer to the last complete write.

In code mode (`EXPO_PUBLIC_AUTH_EMAIL_MODE=code`), Supabase Auth sends numeric verification codes via configured SMTP and the app verifies them directly without deep links. Link mode remains supported using exact allowlisted return URLs (`ticker://auth/email` and `exp://<computer-name>.local:8081/--/auth/email`).

The [identity migration](supabase/migrations/20261223192500_identity.sql) defines one private profile per Auth ID with column grants, constraints, and owner-only RLS policies. Profile photos are cropped to 384×384 JPEG and stored in a private bucket capped at 512 KiB per file with owner-scoped storage policies and short-lived signed URLs.

## Pins, holdings, and community (F-04 & F-06)

The [community migration](supabase/migrations/20261224001200_crypto_community.sql) adds ordered `coin_ids` to the owner-protected profile. The profile's `symbols` column stores up to 15 ordered market pins across USD, CAD (`.TRT`), and FX pairs. Manual holdings of coins and stocks live solely in Expo SecureStore under the active account on the current device. Valuations use deterministic decimal math in integer cents. They suppress totals when a required price is missing, a coin quote is 15 minutes old or a stock price is seven days old.

The Expo app calls Supabase RPCs (`ticker_thread`, `ticker_action`, `ticker_blocks`, `ticker_unblock`) over HTTPS with the signed-in session. Topics cover a cataloged coin (`coin:*`), a canonicalized news URL digest (`news:*`), a cataloged stock/FX symbol (`stock:*`), or a canonical SEC event accession (`event:*`). Public `security invoker` wrappers call narrowly scoped `security definer` routines with an empty `search_path` in `ticker_private`. Clients have zero direct table access to comments, reactions, reports, or blocks.

Top-level comments page by ID and embed chronological 1-level nested `replies`, the author's handle, optional structured position disclosure (`long`, `short`, `none`, `undisclosed`), text, timestamp, aggregate reaction counts, and viewer-specific ownership/reaction flags. Reports hide comments for the reporter, and member blocks (`ticker_private.blocks` in [20261225001500_community_f06.sql](supabase/migrations/20261225001500_community_f06.sql)) hide all comments and replies from the blocked handle across every topic while letting the blocker review and unblock handles from Profile without exposing UUIDs. The 800-character limit and five-second posting cooldown are enforced server-side.

## Market events and filings (F-05)

Fastify's `GET /v1/feed` returns the last 120 days of canonical SEC events (`10-K`, `10-Q`, `8-K`, `DEF 14A`, and `/A` amendments) for the 24 starter US issuers. The API fetches SEC submissions sequentially within SEC fair-access limits, decodes Form 8-K item disclosures, collapses original filings and subsequent `/A` amendments sharing issuer, form family, and effective `reportDate` into one canonical event anchored on the earliest accession while preserving full chronological `revisions[]`, caches results in memory for 10 minutes, and retains the last good copy per company on partial failures.

`GET /v1/securities/:symbol/events` serves one US company's canonical events for its security page. `GET /v1/events/:id` resolves either a canonical event ID or an amendment accession ID, returning full revision history, related company events, and a deterministic close-to-close price reaction computed strictly from already-cached daily history without issuing additional Alpha Vantage calls.

## Development market data & charts

The mobile app builds crisp full-fidelity market paths and formatters in `apps/mobile/src/chart.ts` and shares a 1:1 pixel SVG renderer in `apps/mobile/src/price-chart.tsx` for edge-to-edge card sparklines (`PriceCard`), full-width interactive detail line charts, and interactive daily candlesticks (`CandleChart`). Each chart renders its own vertical gradient fade and spaced dotted starting-price baseline; detail charts add hold-and-drag vertical dotted crosshairs, a sample number for crypto or a date for daily history, and live hero header callbacks. See [DESIGN.md](DESIGN.md) for color rules and thresholds.

- `GET /v1/crypto`: CoinGecko Demo fixed batch for 50 assets in USD, cached 5 minutes in process, honoring HTTP 429 `Retry-After`.
- `GET /v1/news`: merges size- and depth-limited publisher RSS feeds with optional Finnhub crypto news, deduplicating canonical HTTPS URLs without storing article bodies.
- `GET /v1/markets/:market`: serves fixed USD, CAD, and FX directories. USD rows share the 5-minute Finnhub quote cache and build an in-memory session series of up to 30 observed points seeded by previous close, open, and latest quote (never inventing timestamps for highs/lows). CAD and FX use daily observations (up to 100 Alpha Vantage daily bars / 90 Bank of Canada FX averages). `shelf.ts` saves downloaded daily bars in the ignored `private-data/markets/daily.json`, so a restart doesn't spend the daily allowance again. A saved copy also stands in while a download fails.
- `GET /v1/research/:symbol`: returns daily history (up to 100 stock bars or 90 FX observations), Finnhub US quote, SEC XBRL annual facts linked to the exact filing, and internal Twelve Data consistency verification (suppressing series with >10% same-date discrepancy; no Twelve Data prices leave the API).
- `GET /v1/calendar`: returns the expected results date of every listed company and the official economic dates still to come. `calendar.ts` asks Finnhub for one company every 3.5 seconds in the background, and Alpha Vantage once for all, both once a day. It saves the answers in the ignored `private-data/markets/dates.json`. Dates of the two sources within 21 days become one range. A report with a published result gives way to the next one. `releases.ts` holds the 2027 dates of central banks and US statistics offices, typed in from their schedules. It needs new dates before 2028. The route takes no symbol, so it never learns which stocks a reader follows.
- `GET /v1/market`: disabled-by-default development-only Tiingo SPY proxy and breadth counts restricted to one direct LAN socket IPv4 address (`TIINGO_DEVICE_IP`), never honoring forwarded headers.

## Mobile navigation and research

`crypto-home.tsx` owns the five tabs, drill-down pages and shared crypto and news snapshots. The watchlist requests a market directory only for a selected nonempty stock or FX group. The Home briefing requests the SEC feed for Filings or for Following with US pins. The client filters these responses locally. Search uses the bundled instrument catalogs and loaded headlines. Typing does not send the query to a server.

- **Briefing.** `briefing.ts` matches whole words, multiword names and cashtags in headlines. Ambiguous symbols require a cashtag. Following merges matching stories and unmuted pinned US events in reverse chronological order. Saved stores at most 30 references in save order using account-specific, chunked SecureStore writes. It rechecks publisher and SEC links on load. No article bodies, quotes, threads or revision histories are archived. Detail availability depends on the publisher and the active event window.
- **Comparisons.** `compare.ts` converts each seven-day sample to a percentage change from that coin’s first price. The chart uses one scale and sample order. The provider omits point timestamps, so equal sample counts do not guarantee simultaneous observations. Missing or stale quotes, insufficient history or unequal lengths prevent the overlay. The separate 24-hour difference subtracts the second reported change from the first in percentage points.
- **Portfolio.** `holdings.ts` keeps one map of coin ids and stock symbols to quantities, and values it in US or Canadian dollars. It converts with the Bank of Canada rate only when the holdings or payments need it. What was paid is optional, kept as a total in USD or CAD, and saved in one record with the quantities, so an interrupted save can't mix old and new. `gainsOf` subtracts it from today's value in integer cents, with today's exchange rate on both sides, and names the holdings it leaves out. `typed.ts` reads every typed number, here and in alerts and theses, because some keypads offer only a comma. The first save moves an older record of quantities alone into the new one. Allocation divides 1,000 tenths of a percent in proportion to integer-cent positions. Largest remainders receive any leftover tenths. Incomplete or zero-cent portfolios have no allocation chart. A device-local preference masks summary balances and quantities. Editing still exposes the selected quantity. The app requests whole market lists and the whole screener, so the server never learns which symbols are held. Opening a holding's own page does request that symbol.
- **Backup.** `backup.ts` reads the five device-only records through the places named by `recordKey` and writes them to one versioned JSON file. Reading a file applies each feature's own decoder and refuses the whole file if any record fails or loses an entry. Holdings are replaced. Theses, alerts, saved stories and strategy tests are joined by identity, a thesis keeps its later copy, and the number of ideas tried never drops, so an older file can't improve a track record. Holdings are written last, so an interrupted load can be repeated with the same result. `backup-ui.tsx` uses the system's share sheet and file picker. The file names no account.
- **Risk check.** `risk.ts` works on the valued positions on the device. It splits them by type, business group and currency, and applies one chosen move while everything else stays still. The combined price to earnings divides total value by total profit, counts losses, and names any holding without figures. `sectors.ts` holds the business groups, which are Ticker's own.
- **Stock comparison.** `stock-compare.ts` matches daily closes by date and shows the change from the first shared day. It withholds the chart when history is missing or a one-day jump suggests an unadjusted split. Fiscal years are matched by label and must be consecutive. Yearly figures appear only when both companies have them. The three value cases reuse the Valuation Lab and need real free cash flow. Peers come from the cached screener, so they cost no extra price downloads.
- **Memos.** `memo.ts` turns the data a stock page already holds into one list of sections. The preview, the PDF and the text version all read that list, so they show the same facts. Memos cost no extra price download, and no server sees them. `expo-print` renders the page on the device and `expo-sharing` opens the share sheet. The printer runs with scripts enabled, so every piece of text is escaped. A PDF can hold a private thesis, so the app deletes its cached copy after sharing on iOS, and before the next memo on Android.
- **Structured theses (F-08).** `theses.ts` and `theses-ui.tsx` record forecast theses anchored to a fresh observed price (never fabricating entry or exit prices), enforce mandatory invalidation conditions, and append immutable revisions (`v1..v10`) without altering historical snapshots. Theses are stored per account via chunked `SecureStore` (`sessionStore.ts`) on device and have a matching additive Supabase schema ([20261225013000_theses_f08.sql](supabase/migrations/20261225013000_theses_f08.sql)) with database triggers blocking `UPDATE`/`DELETE` on `thesis_versions` and resolved outcomes. Deterministic resolution evaluates target prices or the `±0.8%` directional threshold once the horizon elapses. Profile calibration totals include hidden theses so failed predictions never silently disappear.
- **Financials & Valuation Lab (F-16).** `apps/api/src/research.ts` extracts up to five chronological audited SEC `10-K`/`10-K/A` statements (including CapEx, cash, equity, gross/operating income, and diluted shares) from the existing `companyfacts` endpoint. Each figure has a ranked list of tags, best first, and a tag with conflicting values in one filing gives way to the next. Gross profit may be worked out as revenue minus cost of revenue, and diluted shares may equal basic shares when basic and diluted earnings per share match. Any other gap stays empty and is named on the page. A company that moved to a new registration (Exxon Mobil) uses its old one until the new one has an annual report, which costs one extra request. `apps/mobile/src/valuation.ts` and `valuation-ui.tsx` compute deterministic margins, FCF, YoY growth, CAGR, live implied multiples (`Market cap`, `P/E`, `P/S`, `P/FCF`, `FCF yield`), and a 5-year Bear/Base/Bull/Custom DCF scenario model explicitly labeled as an illustrative forecast rather than a price target. The model starts from positive free cash flow only. Operating cash flow never stands in for it, because it ignores spending on buildings and equipment. Without free cash flow or a share count, `noValueReason` explains why there is no value.
- **Evidence-Grounded AI Suite (F-09, F-10, F-11 & F-17).** `apps/api/src/analyst.ts` exposes `POST /v1/ai/research` (including parallel two-asset comparisons and bounded 2-turn conversational follow-ups), `POST /v1/claims/fact-check`, `POST /v1/ai/community-summary` (F-11 thread bull/bear/contested-claim synthesis), and `POST /v1/ai/thesis-check` (F-17 thesis monitoring against fresh quotes and filings published since creation). Evidence retrieval runs in parallel against warm caches, deterministic finance tools compute all numbers outside the model, the model also receives each company's yearly figures and growth rates, untrusted external text and comments are sanitized before prompting, and responses are coalesced and cached for 5 minutes keyed by `sourceSetHash`. `apps/api/src/claims.ts` judges numeric claims without a model. It reads comparison words (above, at least, between), growth, `doubled` or `halved`, and a named fiscal year, and it gives a verdict only when it recognizes every word. Everything else goes to the model. Personalized buy/sell advice requests are refused locally with zero LLM tokens. Fast LLM synthesis (`gemini-2.5-flash` or `gpt-4.1-mini`, 20 s timeout, JSON output) validates every citation ID and participant handle against retrieved context, stripping uncited factual claims/signals and failing closed to instant deterministic synthesis. `apps/mobile/src/analyst-ui.tsx` provides the header **Ticker AI** `<AnalystHub />`, contextual `<AnalystPanel />`, `<CommunitySummaryCard />` in `Discussion`, `<ThesisCheckCard />` in `ThesisSection`, and inline **Check claim** verdicts (`Supported`, `Contradicted`, `Mixed`, `Forecast`, `Not verifiable`).
- **Watchlist Price & SEC Event Alerts (F-12).** `apps/mobile/src/alerts.ts` and `alerts-ui.tsx` evaluate deterministic `price_above`, `price_below`, and US-stock `sec_filing` rules strictly against fresh quotes (ignoring stale CoinGecko `>=15m` and market `>=7d` quotes) and filings published after `rule.createdAt`. Deliveries are deduplicated idempotently by `deliveryKey`, price rules auto-disable on trigger until explicitly re-armed (`rearmedCount++`), and state persists per account via chunked `SecureStore` (`sessionStore.ts`) with a matching owner-only Supabase schema ([20261225033000_alerts_f12.sql](supabase/migrations/20261225033000_alerts_f12.sql)) enforcing `unique (owner, delivery_key)` and zero direct table access.
- **Deterministic Screener & AI Market Radar (F-15).** `apps/api/src/screener.ts` exposes `GET /v1/screener`, reusing the shared Finnhub quote cache, 6-hour SEC EDGAR XBRL `companyfacts` cache (warmed sequentially in the background within SEC fair-access limits without touching Alpha Vantage or Twelve Data budgets), and SEC event cache to return normalized per-company fundamentals, valuation multiples, and event counts. `apps/mobile/src/screener.ts` and `screener-ui.tsx` run deterministic presets (`High Margin`, `Value & FCF`, `Growth`, `SEC Catalysts`, `US Movers`, `Crypto Radar`) and custom numeric filters client-side inside **Search → Screener**, then optionally send only the narrowed top candidates (up to 5) to `POST /v1/ai/screener-brief` for citation-validated AI synthesis cached by `sourceSetHash`.
- **Research Profile & Live Telemetry (F-07).** `apps/api/src/metrics.ts` instruments every Fastify endpoint and AI orchestration run in bounded zero-PII ring buffers (200 samples per bucket) exposed via `GET /v1/metrics` (p50/p95 latencies, cache hit rate, LLM calls saved, citations issued, advice refusals, and hallucinated citation/handle/symbol blocks). `apps/mobile/src/metrics.ts` and `metrics-ui.tsx` compute multi-dimensional research profile dimensions (`Evidence rigor`, `Forecast calibration`, `Watchlist discipline`) and track account-scoped device-only usage counters in chunked `SecureStore` alongside the live API telemetry card in Profile. `scripts/benchmark.ts` (`npm run metrics`) provides a zero-credential reproducible benchmark, a 14-check AI grounding evaluation harness and the Quant Lab engine checks.

## Quant Lab, flex bot and paper bot (F-19)

`apps/api/src/quant/` holds a deterministic research engine, a tester for strategies that readers build, and a paper trading bot. It uses Kraken's public futures data without a key. There is no order endpoint or exchange account in this code, and no language model decides a result. Everything it saves goes to the ignored `private-data/trading-agent` folder.

| Files | Job |
| --- | --- |
| `kraken.ts`, `collect.ts`, `history.ts`, `store.ts` | Read public quotes, funding and order books. Reduce five-minute records to what was known, and what could be traded, around each hour. Save them with fingerprints. |
| `plan.ts`, `rules.ts` | Dates, coins, costs and limits, fixed before any result, and the three trading rules. |
| `account.ts`, `replay.ts` | One paper account driven by events, the risk gate, and the loop that runs a rule over history. |
| `verify.ts`, `controls.ts`, `judge.ts`, `stats.ts` | A second calculation of every result, tests on invented prices, and the verdict. |
| `study.ts`, `report.ts` | The Bitcoin funding study, the saved report and the reviewer's exam. |
| `signals.ts`, `flex.ts`, `appraise.ts` | The flex bot: the rules a reader can combine, the run over saved prices, and the checks on its result. |
| `follow.ts`, `record.ts` | A reader's strategy followed on live prices, and the saved hourly prices and funding behind it. |
| `assistant.ts`, `agents.ts` | The only door to a language model, the daily limit, and the researcher, skeptic and coach. |
| `bot.ts`, `index.ts` | The live paper run and what the app receives. |

**Data.** The history covers ten perpetual contracts, chosen by how much they traded in the month before the test begins. Two were delisted later and stay in, because dropping them would flatter the results. A decision at the top of an hour uses the last valid quote before it. The order then gets the first new quote from a five-minute record that starts at least five minutes later, at the average price a $1,000 order would have paid.

**Costs.** Each side pays the exchange's 0.05% taker fee and the real spread. Fee, spread and slippage together never count for less than 0.10%. Funding is charged for the exact minutes a position is open.

**Risk gate.** A trade may plan to lose at most 0.5% of the account. It is limited to $1,000 and to a tenth of the account, with five coins at once and no borrowing or shorting. New trades pause for the day after a 2% loss, shrink after falls of 5% and 10% from the high, and stop at 15%. A missing input always refuses the trade. Exits are never blocked.

**Evidence.** The dates are split 60/20/20 before looking for signals. Every rule is registered in an append-only ledger before it is scored. A rule must pass six checks:

1. No use of future data, and a second calculation that agrees.
2. At least 100 trades.
3. Never down 15% from a high.
4. A profit after costs.
5. A higher return than holding the same coins with the same average amount.
6. An evidence score above 3.00. The bar goes higher once so many ideas have been tried that luck alone would be expected to reach it.

Passing all six only earns a wait for review. The last fifth is sealed, `sync` leaves it out, and the exam opens once for a named reviewer who first reproduces the practice results from their own download. The software cannot tell whether that reviewer is independent, so it is up to the owner to choose one.

**One engine.** The backtest and the live bot share the rules, the gate, the account and the fill code. A test runs both over the same prices and expects identical trades. A report stores a fingerprint of the data and of the code that decides results. When the code no longer matches, the app marks the report as out of date, and a run that is already active is halted for good.

**Flex bot.** A strategy that a reader builds in the app runs over the same saved prices, costs and account code. Each rule becomes yes, no or unknown for every hour, using only what was known at that hour. A purchase happens when the buying rule turns true, not for as long as it stays true, so a stopped trade is not bought straight back. A test starts with a pretend $1,000, because the saved quotes price an order of that size. It only buys, never borrows, and never spends more than the account holds. The reader sets the size and the exits, so the lab's risk gate does not apply. `reorder` in `appraise.ts` puts the weeks of a run in 1,000 seeded random orders and returns the typical worst fall and the one that 1 order in 20 exceeds. It is information, not a ninth check. The app compares two saved tests by sending both to the same route again.

Every result is calculated twice, and the API gives no answer when the two disagree. A strategy that traded then faces eight checks. The app shows the first one it fails as the reason to doubt it:

1. A profit after costs.
2. A higher return than holding the same coins with the same average amount.
3. A profit without its best trade. That gain is divided out of the final value, because later trades were sized from the account it had grown.
4. A profit in each half of the test.
5. A profit when costs double.
6. A profit in at least three of every four versions with one number changed. This is left out when no number can change.
7. A better return than the same trades on random dates. A thousand versions keep the coins, sizes and holding times. Dates shortly before the real ones are left out, because those versions would own the very move that set off the trade. The strategy has to beat 95 in 100, and more with every idea the reader has tried.
8. At least 100 trades.

The flex bot reads practice prices only, and a file that reaches into the sealed part is refused. Tests run one after another, and a fourth is turned away until one finishes. The API writes a reader's strategy to disk only when they follow it. It keeps the last 20 answers in memory. The phone keeps the last 20 tests and the number of ideas tried in account-specific SecureStore (`ticker.flex.<user>`). If the saved tests cannot be read, new ones are not written over them.

**Following on live prices.** `follow/log.jsonl` records the exact strategy, its test result and the first hour it may act on, which is always later than the moment of starting. The result is not stored while a run is open. It is recalculated by the flex bot's own code from Kraken's public five-minute record, so a computer that was off misses no prices. Hourly records warm up long averages and are never scored. A decision appears about an hour after it was made, once its fill price is known. If prices are missing, the page keeps the last result and says so. A finished run is saved and never recalculated. 

Kraken serves funding rates for about a year, so a long run cannot depend on asking again. `follow/prices/<contract>.jsonl` keeps every hour that will no longer change: complete hours after two days, hours with gaps after two weeks. The first saved version of an hour stands. The API looks once an hour while it runs, also when nobody opens the app. A catch-up is saved in 30-day parts and continues after an interruption. A damaged price file is set aside and downloaded again. If the API stays off for more than about ten months, funding from the start of that gap is lost and counts as zero. A coin that Kraken removes is closed after a day without prices, as in a test.

A run can be extended while it is open. The log gets a new line with the new length, the rules and earlier results stay as they are, and the page shows the original length. A run counts as judged only after 90 days and 100 finished trades, the number that the eighth check asks for.

This differs from the paper bot, which decides live and fills from the order book.

**Agents.** The model gets text and returns settings, which pass the same schema as a request from a stranger. It cannot run code, read files, see prices or start anything.

- *Researcher.* Gets the rule language, the reader's topic and the outcomes of earlier ideas, and returns up to three proposals. Exits that its own claim does not mention are removed when it already has a selling rule. Every new proposal is written to `agents/log.jsonl` before any of them is scored. Repeats are recognized and not tested again.
- *Tests.* The flex bot's eight checks decide. The bar for luck counts the reader's ideas, the lab's trials and everything the agents ever tried, also when the reader opens the idea later.
- *Skeptic.* A separate conversation that sees rounded results only. Its doubts are shown and never change a verdict.
- *Coach.* Needs five finished trades. It may suggest one changed strategy to test and cannot touch the run.

Sentences with a number that was not in the evidence are cut, though honest rounding is allowed. What the model says it assumed is shown only where the rules bear it out, and what it says it left out is shown as something to check. Every call is counted on disk before it is made (`QUANT_AI_DAILY_CALLS`, 40 by default), and an unreadable count means no more calls that day.

**Paper bot.** The API checks prices 90 seconds after each hour and fills orders from the live order book. Its append-only log is the only record. Each change is written to disk before it counts, and the state is rebuilt from the log after a restart. An hour that was not checked within 30 minutes counts as missed and is never filled in afterwards. After more than two hours without a check, new trades wait for the user while exits keep working. Two servers sharing a folder cannot record the same event, because a write is refused when the log has changed size.

Problems stay inside the bot. A log that cannot be read stops it without stopping the API, and it reads the file again every 30 seconds. A write that fails changes nothing and is tried again. When Kraken is slow, the page waits at most three seconds for live prices and then shows the last hourly check with its time.

| Route | Purpose |
| --- | --- |
| `GET /v1/quant` | The latest report, the ledger, and whether the code still matches |
| `GET /v1/quant/flex` | The coins, dates and costs a test can use |
| `POST /v1/quant/flex` | Test one strategy. Accepted under the same address rule as the paper bot's commands. |
| `POST /v1/quant/draft` | Turn a sentence into rules |
| `GET /v1/quant/agents`, `POST /v1/quant/agents` | The agents' runs and progress, and starting one |
| `GET /v1/quant/follow`, `POST /v1/quant/follow` | Followed strategies, and `start`, `extend` or `stop` |
| `POST /v1/quant/coach` | Ask the coach about one followed strategy |
| `GET /v1/quant/bot` | The paper run: value, positions, trades, activity and any problem |
| `POST /v1/quant/bot` | `start`, `stop`, `allow`, `resume` or `end`. Accepted only from this computer or its home network, judged by the socket address. |

Every `POST` follows that address rule. The routes exist only in the personal preview. In the app, `quant.ts`, `flex.ts` and `agents.ts` reject an answer when any field is wrong, and `paper-ui.tsx` reads the bot every 30 seconds only while the lab is on screen.

## Core evidence constraints

1. Resolve each **Security** independently of ticker changes.
2. Preserve raw source revisions and normalize facts with explicit period, currency, units, and timestamps.
3. Collapse duplicate reports and amendments into one canonical **Event** while keeping revision history and source links.
4. Keep financial calculations deterministic and tested, and clearly separate factual evidence from forecasts.
