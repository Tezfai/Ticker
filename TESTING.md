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

## Isolated database policy tests

Run the SQL test suites under `supabase/tests/` (`identity.sql`, `crypto_community.sql`, `community_f06.sql`) only against an isolated disposable PostgreSQL instance (e.g., local PGlite or a local disposable database) after applying all migrations in `supabase/migrations/`. Every SQL test wraps its fixtures in a transaction and rolls back cleanly.

The SQL suites verify:
- Anonymous denial across profiles, threads, actions, and block lists.
- Owner-only profile RLS, immutable owner IDs, handle uniqueness, pin limits, and owner-scoped JPEG avatar Storage paths.
- Zero direct table access to `ticker_private` tables (`comments`, `reactions`, `reports`, `blocks`, `coins`, `markets`).
- Stock/event topic validation, 1-level reply nesting, cross-topic reply rejection, structured position disclosures, five-second post cooldowns, report hiding, member blocking across all topics, handle-only block list projection (no UUIDs), and unblocking.

## Device testing checklist

Start both servers (`npm run api` and `npm run mobile`) on trusted Wi-Fi and test in Expo Go across dark and light modes:

1. **Identity (F-01):** Email sign-up/verification, sign-in, password recovery, session persistence across restarts, profile edits, and avatar upload/replacement/removal.
2. **Cards & Charts:** Verify the two-column `PriceCard` grid on Home, Coins, and Markets (and single-column layout on narrow screens / large text), dotted baselines, vertical gradients, circular directional arrow badges, full-width detail charts, hold-and-drag crosshair scrubbing with floating timestamp pill and live hero price updates, and the **Line** / **Candles** toggle.
3. **Market Events (F-05):** Open a US stock detail page to inspect **Recent events**, and browse **Markets → USD → Settings → Browse market events**. Verify decoded Form 8-K items, revision history, SEC document/index links, and cached close-to-close price reaction.
4. **Community & Portfolio (F-06):** Test posting with optional position disclosures (`Long`, `Short`, `No position`), 1-level replies, reactions, reporting, blocking/unblocking via Profile, and manual on-device crypto holdings.
