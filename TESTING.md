# Verification

## Repository checks

Run the verification commands from the repository root. The [repository test suite](test/repository.test.mjs) verifies that Git tracks `.gitignore`, excludes sensitive credentials, private planning/internal Markdown files, and generated outputs at all workspace depths, and keeps templates, lockfiles, public docs, and source files visible.

```sh
git ls-files --error-unmatch .gitignore
git diff --check
git diff --cached --check
git status --short --branch --untracked-files=all
```

The root scripts run Biome formatting and lint (`npm run lint`), strict TypeScript typechecking across workspaces (`npm run typecheck`), Node unit/integration tests via `tsx` (`npm test`), and workspace builds including Android and iOS Expo bundle exports (`npm run build`).

## Automated test coverage

- **Identity & Auth (`apps/mobile/test/identity.test.ts`, `email.test.ts`):** Validation, normalization, error redaction, chunked SecureStore session writes, interrupted refresh recovery, exact redirect URL matching, code/link flows, and React runtime alignment.
- **Market Data & Charts (`apps/api/test/crypto.test.ts`, `market.test.ts`, `news.test.ts`, `research.test.ts`, `apps/mobile/test/chart.test.ts`, `crypto.test.ts`, `market.test.ts`):** CoinGecko batch normalization and backoff, Tiingo threshold boundaries and direct-device gating, RSS host/DTD validation, Alpha Vantage bar integrity, SEC XBRL annual fact matching, Twelve Data discrepancy suppression, crisp 1:1 pixel chart path geometry, extrema-preserving downsampling, scrub index mapping, WCAG `>= 4.5:1` contrast verification, and neutral `±0.8%` to `4%` color scaling.
- **Market Events (`apps/api/test/filings.test.ts`, `apps/mobile/test/feed.test.ts`):** Canonical amendment grouping and revision preservation, decoded Form 8-K item labels, deterministic close-to-close price reaction math, non-fetching cached history reads, ranking/muting, and SEC archive URL sanitization.
- **Community & Holdings (`apps/mobile/test/community.test.ts`):** Exact decimal integer-cent holdings math, stale/incomplete total suppression, F-06 stock/event topic validation, disclosure labels, nested reply reaction updates, and author blocking state helpers.
- **Briefing and search** (`apps/mobile/test/briefing.test.ts`, `discovery.test.ts`, `market.test.ts`) cover headline matching, event mutes, bookmark validation and capacity, search ranking, fresh movers, ordering and market pin limits.
- **Compare and allocation** (`apps/mobile/test/compare.test.ts`, `chart.test.ts`, `briefing.test.ts`) cover percentage scales, flat and mismatched histories, sample labels, stale quotes, large balances and allocation rounding.
- **Structured theses (F-08)** (`apps/mobile/test/theses.test.ts`) cover catalog asset validation, immutable revision appending, target-price and `±0.8%` directional resolution, early invalidation, calibration totals retaining hidden losers, and storage payload validation.
- **Financials & Valuation Lab (F-16)** (`apps/api/test/research.test.ts`, `apps/mobile/test/valuation.test.ts`) cover 5-year SEC XBRL extraction with diluted shares and extended metrics, compact USD/multiple/percent formatting, margin/FCF/CAGR/implied-multiple formulas, fail-closed missing-input handling, and hand-verified 5-year DCF Bear/Base/Bull monotonicity.
- **Evidence-Grounded AI Suite (F-09, F-10, F-11 & F-17)** (`apps/api/test/analyst.test.ts`, `apps/mobile/test/analyst.test.ts`) cover single- and two-entity resolution, personalized advice refusal with zero LLM calls, multi-asset comparison merging and follow-up history, in-flight coalescing and `sourceSetHash` response caching, hallucinated-citation and hallucinated-handle stripping, forecast classification, deterministic numeric SEC claim verification (`Supported`/`Contradicted`), F-11 community bull/bear/contested summaries, F-17 deterministic move/target-gap calculations and uncited signal filtering, and unsafe citation URL sanitization.
- **Watchlist Price & SEC Event Alerts (F-12)** (`apps/mobile/test/alerts.test.ts`) cover threshold parsing, catalog asset and cap validation, fresh vs. stale quote filtering, idempotent delivery deduplication, price rule auto-disable and re-arming, SEC filing timestamp cutoff (`filedAt > createdAt`) and high-impact filtering, and malformed storage rejection.
- **Screener & Market Radar (F-15)** (`apps/api/test/screener.test.ts`, `apps/mobile/test/screener.test.ts`) cover deterministic margin/FCF-yield/valuation-multiple calculations, screener route coverage, preset & custom numeric filters (`High Margin`, `Value & FCF`, `Growth`, `SEC Catalysts`, `US Movers`, `Crypto Radar`), stale quote exclusion, AI candidate brief validation stripping hallucinated tickers/citations, and `sourceSetHash` response caching.

## Isolated database policy tests

Run the SQL test suites under `supabase/tests/` (`identity.sql`, `crypto_community.sql`, `community_f06.sql`, `theses_f08.sql`, `alerts_f12.sql`) only against an isolated disposable PostgreSQL instance (e.g., local PGlite or a local disposable database) after applying all migrations in `supabase/migrations/`. Every SQL test wraps its fixtures in a transaction and rolls back cleanly.

The SQL suites verify:
- Anonymous denial across profiles, threads, actions, block lists, theses, calibration summaries, and alerts.
- Owner-only profile RLS, immutable owner IDs, handle uniqueness, pin limits, and owner-scoped JPEG avatar Storage paths.
- Zero direct table access to `ticker_private` tables (`comments`, `reactions`, `reports`, `blocks`, `coins`, `markets`, `theses`, `thesis_versions`, `alert_rules`, `alert_deliveries`).
- Stock/event topic validation, 1-level reply nesting, cross-topic reply rejection, structured position disclosures, five-second post cooldowns, report hiding, member blocking across all topics, handle-only block list projection (no UUIDs), and unblocking.
- Append-only thesis version immutability triggers (`UPDATE`/`DELETE` rejected), hidden thesis visibility isolation, and inclusion of hidden theses in aggregate calibration counts.
- Owner-only alert rule/delivery isolation, database-enforced idempotent `(owner, delivery_key)` deduplication, cross-account mutation denial, and price-rule auto-disable/re-arm behavior.

## Device testing checklist

Start both servers (`npm run api` and `npm run mobile`) on trusted Wi-Fi and test in Expo Go across dark and light modes:

1. **Identity (F-01):** Email sign-up/verification, sign-in, password recovery, session persistence across restarts, profile edits, and avatar upload/replacement/removal.
2. **Cards and charts.** Check Home carousel and compact rows, two-column grids in Coins and Markets, narrow widths, large text, dotted baselines, gradients, signed changes and the Line / Candles switch. Scrub a coin and a stock. Expect a sample position for crypto and a date for daily history.
3. **Market Events (F-05):** Open a US stock detail page to inspect **Recent events**, and browse **Markets → USD → Settings → Browse market events**. Verify decoded Form 8-K items, revision history, SEC document/index links, and cached close-to-close price reaction.
4. **Community & Portfolio (F-06):** Test posting with optional position disclosures (`Long`, `Short`, `No position`), 1-level replies, reactions, reporting, blocking/unblocking via Profile, and manual on-device crypto holdings.
5. **Watchlist and Search.** Switch groups on Home, edit pins and pull to refresh. Check the movers strip, then search for `$BTC`, `SHOP` and `USD/CAD`. Pin from detail. Test Back, including Android hardware Back, and check that search text, sort and scroll return. Revisit Markets from another tab and verify USD opens first.
6. **Briefing.** Pin a coin and a US stock, inspect Following and check muted companies. Open a publisher and a discussion separately. Save a story and a filing, restart, remove one and switch accounts. Verify device-local isolation and failure messaging offline.
7. **Compare.** Change the second coin and drag across the plot. Verify both lines begin at zero and the 24-hour difference is labeled separately. Test stale quotes and unequal sample counts. Neither should yield an overlay.
8. **Portfolio.** Add and edit several positions. Check allocation totals, the Other group, stale data suppression and the eye button across restarts and accounts. Verify hidden amounts remain absent from screen reader labels. Confirm the editor shows the selected quantity.
9. **Structured theses (F-08).** Open a coin and a US stock, record a forecast thesis anchored to a fresh price, append an immutable `v2` revision, expand **History**, test **Hide** / **Invalidate**, and verify the **Theses & calibration** scorecard on Profile retains hidden theses in its totals after a restart.
10. **Financials & Valuation Lab (F-16).** Open a US stock (e.g., `AAPL`, `MSFT`, `NVDA`), switch the 5-year bar chart between **Revenue**, **Net income**, and **Free cash flow**, tap an earlier fiscal year to inspect its SEC filing link, review **Key ratios**, and open **Valuation lab** to test **Bear / Base / Bull** presets and growth / WACC / terminal-multiple steppers.
11. **Evidence-Grounded AI Suite (F-09, F-10, F-11 & F-17).** Tap the header **Sparkles** icon to open **Ticker AI** and run a side-by-side comparison (`Compare AAPL vs MSFT`) plus a follow-up question. On any stock, coin, or SEC event page, test `<AnalystPanel />` and **Fact-check**. Inside a populated `Discussion`, tap **AI Brief** (F-11) and **Check claim** (F-10). On any active structured thesis, tap **Check vs. evidence** (F-17) and confirm verdict, invalidation risk, deterministic calculations, and clickable SEC/quote citations.
12. **Watchlist Price & SEC Event Alerts (F-12).** Add a price threshold (using quick `%` presets) on a coin or stock and a **New SEC filing** rule on a US stock. Pull down to refresh, open the header **Bell** to inspect the **Alert Center** inbox and active rules, test **Pause / Resume**, **Re-arm**, and tapping a triggered delivery to jump straight to the chart or SEC event page.
13. **Screener & Market Radar (F-15).** Open **Search → Screener & Radar**, cycle through presets (`High Margin`, `Value & FCF`, `Growth`, `SEC Catalysts`, `US Movers`, `Crypto Radar`), toggle custom numeric filters and sort orders, tap **Explain top candidates (AI)** to inspect the grounded AI radar brief, and tap any candidate to jump straight to its detail page.
