# Mobile design direction

F-01 uses black and off-white surfaces, restrained mint accents, a custom geometric T mark and a skyline illustration on the welcome screen. Light and dark modes are switchable and saved on device. The default is dark. Forms use visible labels, a single primary action, inline errors and a three-step setup indicator. Pinned coins show checkmarks and a count. The skyline is decorative.

## Navigation and Home

Keep Home, Coins, Search, Markets and Portfolio within thumb reach on the main screens. Put refresh, profile and theme controls in the header. Support pull-to-refresh and return from a detail page to the originating list. Use the same signed change labels on every surface.

Home opens with pinned coins in selection order. Switch Watchlist to USD, CAD or FX using the group name. Offer horizontally scrolling cards with a glimpse of the next pin and a compact list option. Keep the oldest available observation and period near the group. The 24h movers strip counts coins with a fresh reported change across the catalog. It opens Search, which shows gainers and losers until the reader enters a query.

Search should match symbols and names across markets, with exact matches ahead of partial ones. Label the market so similar symbols can be distinguished. Coins and Markets offer Default, Gainers, Losers and A–Z. In change-based sorts, put stale and unavailable moves last.

Use the selected coin's 24-hour change for the chart accent. Keep it gray through ±0.8% inclusive and progressively increase red or green to a 4% cap. A signed number provides direction in the list even inside the neutral band. At 15 minutes label the quote stale and suppress its change. Missing prices remain unavailable. Portfolio shows the oldest timestamp used and hides incomplete totals.

Briefing leads with one story or event, then compact rows. Latest shows crypto news, Following matches pinned coins and US companies, Filings shows unmuted SEC events and Saved lists bookmarks newest save first. Show the source, time and a separate bookmark action. Headlines open publisher links. Discuss opens the member thread for that URL. Filing cards open the event with its revisions. Identify the public handle before posting and expose reaction labels, counts and selection state.

Coin detail shows the current quote, its timestamp, a seven-day chart, related headlines and the coin thread. Scrubbing shows the sample number and change from the first sample. Compare uses a solid mint line and a dashed violet line, a common percentage scale, and a separate 24-hour difference in percentage points. Explain gaps in coverage where the overlay would appear.

Portfolio pairs a ring with a text legend for the four largest positions and groups the rest as Other. Hide balances masks quantities and dollar amounts on the summary while keeping allocation percentages readable. The quantity remains editable. Suppress the total and ring when a held price is stale or unavailable.

Markets uses the same tabs, search field, compact rows and signed changes as Coins. Each new visit opens the full USD list. Place the market code and sliders icon together beside the result count. In that menu, switch USD, CAD or FX, edit the selected market’s pins or filter to pinned rows. Place saved pins first and mark them with a star. Pin order follows selection order. Returning from a detail view restores the current market and search.

Show a line chart in every market row with at least two valid points. Use the same stroke, spacing and signed change layout as Coins. US session charts start with the previous close, open and latest reported price when available. CAD uses up to 100 daily closes and FX up to 90 daily averages. Label the period and oldest quote above the list. Horizontal spacing represents sample order. At standard text sizes keep charts visible down to 320 pixels. Below that width or above 1.15× text scale, prioritize readable prices. Apply the same neutral graphic band as Coins to each row’s change. At seven days mark a market observation stale and hide its change and graphic.

The USD settings screen also contains SEC filings and a private Tiingo summary. Identify SPY as the proxy and label incomplete coverage. A stock can count as up or down inside the SPY neutral band. US detail shows Finnhub’s quote time. Annual financials link to SEC filings.

Stock details open on a line of daily closing prices. Offer **Line** and **Candles** when all four daily prices are available. The line range covers closes and the candle range covers lows through highs. FX detail uses daily averages. Color each daily line by the change between its two latest observations, which can differ from the US session quote. Show stale history in gray with a label after seven days. Each candle keeps its own open-to-close direction.

## Longer-term information hierarchy

| Surface | Reading order |
| --- | --- |
| Home | Market context and search, followed or trending events, a lead story with source and time, movers, compact watchlist rows, then relevant discussions |
| Security | Ticker and company, quote and freshness, chart with time ranges, key metrics, sourced analysis, then event-specific discussion |
| News and events | Topic filters, one lead event, then a chronological list with source, timestamp, affected securities and a path to the evidence and thread |

Keep the portfolio manual and private. Keep trading and broker controls out of the research experience.

## Visual style

Dark mode uses a black canvas (`#000000`), near-black charcoal cards (`#141519`) and quiet dividers (`#24272E`). Gains (`#81C995`) and losses (`#F28B82`) use high-contrast market accents paired with circular directional arrow badges; light mode uses `#137333` and `#C5221F`. Keep mint for actions, align tabular figures and put source and freshness beside the information they qualify. Avoid neon glows, decorative waves, excessive pills and green or red page backgrounds.

Use crisp, full-fidelity linear market paths rendered in 1:1 pixel coordinates on every price chart — preserving authentic price peaks and dips without rubbery curve smoothing — with a spaced dotted horizontal baseline at the period start and a rich vertical gradient fade to transparent beneath the path. Coins and Markets display assets in a responsive two-column card grid (single-column below 340 px or above 1.15× text scale) with edge-to-edge bottom sparklines. Detail line and candlestick charts span full card width with interactive hold-and-drag vertical dotted crosshairs, a floating sample or date label, live scrubbed hero prices and a segmented **Line** / **Candles** control for OHLC series. Keep the line and fill gray within the neutral band. A signed change remains readable independently of the chart color. Leave the chart out when fewer than two samples are available.

## Market color

Use the **S&P 500** as the long-term market reference. For now the owner approved **SPY** as a stand-in, labeled "Market proxy: SPY". Apply the same thresholds below to SPY's own daily change. The working assumption is daily percentage change from the previous close in the same feed. Confirm the interval and session before implementation.

| S&P 500 change | Market chart accent |
| --- | --- |
| Below −0.8% | Muted red, deepening as the decline grows |
| −0.8% through +0.8%, inclusive | Neutral gray |
| Above +0.8% | Muted green, deepening as the gain grows |

Start at gray on each boundary. Increase intensity smoothly with the distance beyond the band, using the same scale in both directions. Cap intensity to preserve contrast. Choose the cap during visual testing. Use the original change for classification before display rounding.

Label the benchmark, signed percentage, session and as-of time. Keep the chart geometry faithful to the plotted data. If a security moves against the market, its own signed change and direction must remain clear. Confirm which security charts inherit the market accent before building them.

Missing or stale benchmark data should show a neutral treatment with an explicit unavailable or stale label. Never substitute a 0% move. Screen readers should convey direction and magnitude independently of color.
