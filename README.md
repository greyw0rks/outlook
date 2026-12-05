# OUTLOOK

OUTLOOK is a forecasting terminal for SOL/USD, U.S. headline inflation, and New York City weather. Use Ranked Arena to submit free probability forecasts. Brier score, XP, accuracy, and the forecast ledger use confirmed outcomes. Individual forecasts, watchlists, and Studio drafts are stored in this browser. Shared challenges use the OUTLOOK sign-in service and durable challenge records.

## Run and deploy

Use Node 22 or newer. Run `npm test` and `npm run build`. Use `vercel dev` to start a development server with the market API. The Vercel deployment serves the landing page, terminal, markets, Ranked Arena, Intelligence, Portfolio, Forecasting DNA, standings, Academy, and Studio. On Vercel, **Challenges** opens the shared OUTLOOK service on ChatGPT Sites so participants keep their existing handles and invite links. The shared service hosts the same market frontend and uses the D1 migrations in `drizzle/`.

## How markets recur

Kraken's public SOL/USD OHLC endpoint has an independent stream for each of the four cadences. OUTLOOK gives each candle a deterministic ID using symbol, cadence, and the source's candle start. The current candle becomes the open market as the source advances. This derives the same schedule for every viewer and has no publisher job to miss or duplicate. The terminal refreshes while open. The API preserves provider timestamps and short-caches responses.

The question is identical for every interval: did SOL/USD close strictly above its opening price? The last, uncommitted Kraken candle never decides an outcome. A committed close equal to its opening price resolves NO. If one cadence is unavailable, the other cadences keep working. Missing data stays pending. Kraken exposes 720 recent committed candles per cadence. The browser persists a forecast's resolved outcome once it sees the evidence.

Shared challenges count one forecast per eight-hour UTC market window. They use two finalized four-hour Kraken candles as price evidence and keep applied outcomes in D1. Existing handles are preserved. Legacy simulated challenge records are omitted from the live leaderboard.

The daily Central Park market opens 24 hours before the forecast cutoff at midnight local standard time (05:00 UTC). The National Weather Service's first full-day CLINYC report after the observation day determines whether the maximum reached 50°F. OUTLOOK derives the daily markets from the clock and verifies reports as users visit. A daily scheduled request at 16:00 UTC also checks for results. An unverifiable reading becomes invalid 48 hours after the observation day ends.

The November 2026 CPI market closes at the BLS's scheduled release time on December 10 at 13:30 UTC. It resolves YES if the first release reports a year-over-year increase above 3.0% for all-items, U.S. city average CPI-U before seasonal adjustment. Exactly 3.0% resolves NO. Missing evidence leaves the market pending for up to three days. This pilot covers one CPI release.

Both deployments use the same event endpoint and D1 result archive. Each resolved result preserves the official source payload, its SHA-256 fingerprint, and the rule version. Invalid results award no XP. These markets are free to forecast.

## Solana devnet

The SOL/USD test-USDC program and command-line client are in `program/`. The app links to the deployed devnet market. The website's free prediction cards do not submit Solana transactions. See [Devnet pilot](DEVNET-PILOT.md) for the program ID, escrow, CLI, and evidence requirements.
