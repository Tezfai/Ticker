# Architecture

## Overview

The private npm workspace contains two TypeScript apps (`apps/mobile`, `apps/api`), a shared JSON catalog (`packages/catalog`), and Supabase SQL migrations and tests (`supabase/`). Expo Router in `apps/mobile` starts at the session gate. A development-only `/diagnostics` route checks Fastify's `GET /health` in `apps/api`.

The API workspace validates local configuration with Zod. A separate command (`npm run check:cloud`) probes Supabase public key discovery or reads Auth settings. No account data passes through local HTTP.

## Identity and onboarding (F-01)

The mobile client talks directly to Supabase over HTTPS using a publishable key and the user's session. Supabase Auth manages email verification, password recovery, and optional OAuth with PKCE. Expo SecureStore holds chunked session fragments, the PKCE verifier, and a pointer to the last complete write.

In code mode (`EXPO_PUBLIC_AUTH_EMAIL_MODE=code`), Supabase Auth sends numeric verification codes via configured SMTP and the app verifies them directly without deep links. Link mode remains supported using exact allowlisted return URLs (`ticker://auth/email` and `exp://<computer-name>.local:8081/--/auth/email`).

The [identity migration](supabase/migrations/20261223192500_identity.sql) defines one private profile per Auth ID with column grants, constraints, and owner-only RLS policies. Profile photos are cropped to 384×384 JPEG and stored in a private bucket capped at 512 KiB per file with owner-scoped storage policies and short-lived signed URLs.

## Pins, holdings, and community (F-04 & F-06)

The [community migration](supabase/migrations/20261224001200_crypto_community.sql) adds ordered `coin_ids` to the owner-protected profile. The profile's `symbols` column stores up to 15 ordered market pins across USD, CAD (`.TRT`), and FX pairs. Manual crypto holdings live solely in Expo SecureStore under the active account on the current device; valuations use deterministic decimal math in integer cents and suppress totals when any required quote is missing or >= 15 minutes old.

The Expo app calls Supabase RPCs (`ticker_thread`, `ticker_action`, `ticker_blocks`, `ticker_unblock`) over HTTPS with the signed-in session. Topics cover a cataloged coin (`coin:*`), a canonicalized news URL digest (`news:*`), a cataloged stock/FX symbol (`stock:*`), or a canonical SEC event accession (`event:*`). Public `security invoker` wrappers call narrowly scoped `security definer` routines with an empty `search_path` in `ticker_private`. Clients have zero direct table access to comments, reactions, reports, or blocks.

Top-level comments page by ID and embed chronological 1-level nested `replies`, the author's handle, optional structured position disclosure (`long`, `short`, `none`, `undisclosed`), text, timestamp, aggregate reaction counts, and viewer-specific ownership/reaction flags. Reports hide comments for the reporter, and member blocks (`ticker_private.blocks` in [20261225001500_community_f06.sql](supabase/migrations/20261225001500_community_f06.sql)) hide all comments and replies from the blocked handle across every topic while letting the blocker review and unblock handles from Profile without exposing UUIDs. The 800-character limit and five-second posting cooldown are enforced server-side.

## Market events and filings (F-05)

Fastify's `GET /v1/feed` returns the last 120 days of canonical SEC events (`10-K`, `10-Q`, `8-K`, `DEF 14A`, and `/A` amendments) for the 24 starter US issuers. The API fetches SEC submissions sequentially within SEC fair-access limits, decodes Form 8-K item disclosures, collapses original filings and subsequent `/A` amendments sharing issuer, form family, and effective `reportDate` into one canonical event anchored on the earliest accession while preserving full chronological `revisions[]`, caches results in memory for 10 minutes, and retains the last good copy per company on partial failures.

`GET /v1/securities/:symbol/events` serves one US company's canonical events for its security page. `GET /v1/events/:id` resolves either a canonical event ID or an amendment accession ID, returning full revision history, related company events, and a deterministic close-to-close price reaction computed strictly from already-cached daily history without issuing additional Alpha Vantage calls.

## Development market data & charts

The mobile app builds crisp full-fidelity market paths and formatters in `apps/mobile/src/chart.ts` and shares a 1:1 pixel SVG renderer in `apps/mobile/src/price-chart.tsx` for edge-to-edge card sparklines (`PriceCard`), full-width interactive detail line charts, and interactive daily candlesticks (`CandleChart`). Each chart renders its own vertical gradient fade and spaced dotted starting-price baseline; detail charts add hold-and-drag vertical dotted crosshairs, a sample number for crypto or a date for daily history, and live hero header callbacks. See [DESIGN.md](DESIGN.md) for color rules and thresholds.

- `GET /v1/crypto`: CoinGecko Demo fixed batch for 50 assets in USD, cached 5 minutes in process, honoring HTTP 429 `Retry-After`.
- `GET /v1/news`: merges size- and depth-limited publisher RSS feeds with optional Finnhub crypto news, deduplicating canonical HTTPS URLs without storing article bodies.
- `GET /v1/markets/:market`: serves fixed USD, CAD, and FX directories. USD rows share the 5-minute Finnhub quote cache and build an in-memory session series of up to 30 observed points seeded by previous close, open, and latest quote (never inventing timestamps for highs/lows). CAD and FX use daily observations (up to 100 Alpha Vantage daily bars / 90 Bank of Canada FX averages).
- `GET /v1/research/:symbol`: returns daily history (up to 100 stock bars or 90 FX observations), Finnhub US quote, SEC XBRL annual facts linked to the exact filing, and internal Twelve Data consistency verification (suppressing series with >10% same-date discrepancy; no Twelve Data prices leave the API).
- `GET /v1/market`: disabled-by-default development-only Tiingo SPY proxy and breadth counts restricted to one direct LAN socket IPv4 address (`TIINGO_DEVICE_IP`), never honoring forwarded headers.

## Mobile navigation and research

`crypto-home.tsx` owns the five tabs, drill-down pages and shared crypto and news snapshots. The watchlist requests a market directory only for a selected nonempty stock or FX group. The Home briefing requests the SEC feed for Filings or for Following with US pins. The client filters these responses locally. Search uses the bundled instrument catalogs and loaded headlines. Typing does not send the query to a server.

- **Briefing.** `briefing.ts` matches whole words, multiword names and cashtags in headlines. Ambiguous symbols require a cashtag. Following merges matching stories and unmuted pinned US events in reverse chronological order. Saved stores at most 30 references in save order using account-specific, chunked SecureStore writes. It rechecks publisher and SEC links on load. No article bodies, quotes, threads or revision histories are archived. Detail availability depends on the publisher and the active event window.
- **Comparisons.** `compare.ts` converts each seven-day sample to a percentage change from that coin’s first price. The chart uses one scale and sample order. The provider omits point timestamps, so equal sample counts do not guarantee simultaneous observations. Missing or stale quotes, insufficient history or unequal lengths prevent the overlay. The separate 24-hour difference subtracts the second reported change from the first in percentage points.
- **Portfolio.** `holdings.ts` allocates 1,000 tenths of a percent in proportion to integer-cent positions. Largest remainders receive any leftover tenths. Incomplete or zero-cent portfolios have no allocation chart. A device-local preference masks summary balances and quantities. Editing still exposes the selected quantity.
- **Structured theses (F-08).** `theses.ts` and `theses-ui.tsx` record forecast theses anchored to a fresh observed price (never fabricating entry or exit prices), enforce mandatory invalidation conditions, and append immutable revisions (`v1..v10`) without altering historical snapshots. Theses are stored per account via chunked `SecureStore` (`sessionStore.ts`) on device and have a matching additive Supabase schema ([20261225013000_theses_f08.sql](supabase/migrations/20261225013000_theses_f08.sql)) with database triggers blocking `UPDATE`/`DELETE` on `thesis_versions` and resolved outcomes. Deterministic resolution evaluates target prices or the `±0.8%` directional threshold once the horizon elapses. Profile calibration totals include hidden theses so failed predictions never silently disappear.
- **Financials & Valuation Lab (F-16).** `apps/api/src/research.ts` extracts up to five chronological audited SEC `10-K`/`10-K/A` statements (including CapEx, cash, equity, gross/operating income, and diluted shares) from the existing `companyfacts` endpoint with zero extra provider requests, omitting conflicting values within an accession. `apps/mobile/src/valuation.ts` and `valuation-ui.tsx` compute deterministic margins, FCF, YoY growth, CAGR, live implied multiples (`Market cap`, `P/E`, `P/S`, `P/FCF`, `FCF yield`), and a 5-year Bear/Base/Bull/Custom DCF scenario model explicitly labeled as an illustrative forecast rather than a price target.
- **Evidence-Grounded AI Analyst & Claim Fact-Checker (F-09 & F-10).** `apps/api/src/analyst.ts` exposes `POST /v1/ai/research` and `POST /v1/claims/fact-check`. Evidence retrieval runs in parallel against warm caches, deterministic finance tools compute all numbers outside the model, untrusted external text is sanitized before prompting, and responses are coalesced and cached for 5 minutes keyed by `sourceSetHash`. Personalized buy/sell advice requests are refused locally with zero LLM tokens. Fast optional LLM synthesis (`gemini-2.5-flash` or `gpt-4.1-mini`, 12 s timeout, JSON output) passes through `validateGroundedClaims` so hallucinated citation IDs and uncited factual claims are stripped, failing closed to instant deterministic evidence synthesis. `apps/mobile/src/analyst-ui.tsx` embeds `<AnalystPanel />` on stock, coin, and event pages and wires inline **Check claim** verdicts (`Supported`, `Contradicted`, `Mixed`, `Forecast`, `Not verifiable`) into `Discussion`.

## Core evidence constraints

1. Resolve each **Security** independently of ticker changes.
2. Preserve raw source revisions and normalize facts with explicit period, currency, units, and timestamps.
3. Collapse duplicate reports and amendments into one canonical **Event** while keeping revision history and source links.
4. Keep financial calculations deterministic and tested, and clearly separate factual evidence from forecasts.
