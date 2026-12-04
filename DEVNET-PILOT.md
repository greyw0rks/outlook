# OUTLOOK devnet pilot

The [program is deployed on Solana devnet](https://explorer.solana.com/address/6qKr2NLNppax423yCcBnoAx918NQBQEAZutRL8w6HxZx?cluster=devnet). Its deployment wallet public address is `Eq71YuVbYwBXmyc2aQPvJvd5XYnG5uASoqbwJepHpt2e`.

The [first market account](https://explorer.solana.com/address/EquAeVsBFYKdR484EBfbMZyJbB7RqME7wZ7fSqBgw471?cluster=devnet) asks whether SOL/USD settles above $150 at 18:00 UTC on December 11, 2026. The [initialized vault](https://explorer.solana.com/address/36q9AxaMaydb8S4cvRGwm1prHj8Bi1vBmUEv3HAJWgqw?cluster=devnet) was empty at creation.

The Rust program in `program/` supports fully collateralized matched YES/NO positions, one-time claims, and refunds after a void. It requires a fully verified Pyth SOL/USD update whose previous and current publish times straddle close. If no eligible update is submitted within 24 hours, the program can void the round. The browser is in practice mode, and the devnet program currently has a separate CLI.

Install the pinned dependencies with `npm ci` under `program/client/`. Run `node market.mjs` to see the available commands. All commands use the devnet RPC. Pass a signer by local keypair path and keep those files out of Git. The pair command uses the two signers' existing devnet USDC associated token accounts. The resolve command accepts a fully verified Pyth receiver account.

The pilot starts with one SOL/USD threshold market, one UTC close timestamp, one evidence feed, and the Circle devnet USDC mint. The web app keeps free ranked forecasts and simulated minute markets in practice mode.

## Shared accounts

- Add a same-origin API and a durable database. Suggested first deployment is a Sites Worker with D1. Store user IDs, wallet links, one-time challenges, sessions, market definitions, forecasts and resolution evidence.
- Issue a short-lived, domain-bound Sign In With Solana challenge. Verify the signature against the stored challenge, consume the nonce once, then create a secure HTTP-only session. Wallet address is proof of an identity binding, while the app uses its own user ID.
- Move forecasts and ranking inputs to server-authoritative records. Enforce a single editable forecast per player and round until close. Run scoring from confirmed outcomes and migrate guest data only through an explicit, idempotent import or keep it in practice mode.
- Acceptance checks cover cross-device sign-in, denied expired and replayed challenges, cross-account access isolation, and server rejection of late forecasts.

[Solana message authentication guide](https://solana.com/developers/docs/frontend/messages-and-auth)

## Live oracle resolution

- Persist the exact feed ID, UTC close, comparison operator, threshold, acceptable time window, and confidence limit in the market definition before opening. Publish how a price on the threshold is treated and when missing or out-of-bounds evidence causes a void.
- Run a scheduled, retryable resolver to fetch a signed observation at the defined timestamp. Keep a copy of the evidence and publish the feed, timestamp, price, confidence and transaction reference. For devnet payouts, make the on-chain program verify the Pyth receiver account and market criteria. Check devnet availability and credentials for the chosen Pyth delivery path before fixing the demo date.
- Acceptance checks cover threshold equality, a wrong feed, invalid price time, excessive confidence width, a missing observation, and duplicate resolver runs. Confirm the on-chain result before updating ranks or showing a payout as claimable.

[Pyth timestamped price updates](https://docs.pyth.network/api-reference/hermes/price-updates-at-time) · [Pyth price verification on Solana](https://docs.pyth.network/pro/use-prices-on-blockchain/solana)

## Devnet USDC settlement

- Deploy a devnet Solana program with a market account, collateral vault controlled by a program-derived authority, positions, a final outcome or void, and one-time claims. Circle test USDC funds the vault and participants need devnet SOL for fees.
- Use fully collateralized complete sets for the first paid test round. One unit of locked USDC backs one YES share and one NO share. A winning share redeems for one unit, a losing share for zero. Define a solvent void rule before opening, including how the smallest unit rounds. Leave secondary trading for a later increment unless the first demo requires it.
- In the app, show test-token balances separately from practice points. Confirm deposits and claims through devnet RPC and expose transaction links. Use an indexer or finalized-signature reconciliation to keep the app ledger synced when a browser disconnects after signing.
- Acceptance checks use two funded test wallets. Deposit, acquire opposing positions, submit one verified outcome, claim, verify escrow conservation, reject a second claim, and run a separate void case.

[Circle testnet faucet](https://faucet.circle.com/) · [Solana program-derived addresses](https://solana.com/developers/docs/core/pda) · [SPL token transfers](https://solana.com/developers/docs/tokens/basics/transfer-tokens)
