# AGENTS.md

## Repo layout (two independent JS/TS package roots + Rust contract + judge demo)
- Root (`/`): Expo/React Native mobile app (Expo SDK 54, Expo Router, React 19). Main code in `app/`, `components/`, `hooks/`, `lib/`, `services/`, `store/`, `locales/`, `types/`. Uses `pnpm-lock.yaml` (`lockfileVersion: 9.0`, `packageManager: pnpm@11.24.0`). Root `pnpm-workspace.yaml` ONLY sets `allowBuilds.protobufjs` — it does **not** include `linkora-socials-backend` or `demo`.
- `linkora-socials-backend/`: **separate** pnpm monorepo (`packageManager: pnpm@8.15.0`, `lockfileVersion: 6.0`, its own `pnpm-workspace.yaml` and lockfile — not a git submodule). Contains `apps/backend` (NestJS + MongoDB + Stellar SDK **v13.3.0**) and `apps/landing` (Next.js 14).
- `contracts/linkora-social/`: standalone Rust crate (`linkora-social`, `soroban-sdk 22.0.11` via `Cargo.lock`), `#![no_std]` Soroban contract. Has its own `.gitignore` (`/target`, `Cargo.lock.bak` — `Cargo.lock` IS committed).
- `contracts/artifacts/linkora-social-source.tar.gz`: **IMMUTABLE** published source archive. Its sha256 `84fd900e768f6ee2e49c10d4756e3df82d8dca562f922dffa619ab34b4540362` is embedded in on-chain Wasm metadata (`contractmetav0` `source_sha256`). **NEVER regenerate or overwrite it.** `scripts/build-contract.sh` and `scripts/verify-build.sh` read its hash and never write to it.
- `demo/`: standalone npm package (`@stellar/stellar-sdk` **17.5.0**, `type: module`, ESM `.mjs`, `engines.node >= 22.12.0`, committed `package-lock.json`). Pure Node judge demo — zero dependency on Expo, MongoDB, or Rust (except optional `-- --rebuild`).
- `docs/archive/`: pre-hackathon status/planning markdown files moved out of root during hackathon packaging. Not current behavior specs.

## Live deployment facts (Stellar testnet)
- **Contract v2 ID**: `CBLY4CTFEXNRDZQRJ67WMCXEP36SVD73T6L6FGWYBXQ5HWX5POSPDTWU` (v1 `CDARW5…` is superseded — never use v1).
- **Wasm sha256**: `fe76f71bd20a254649bfe20117bc951ded69d8ff435e8f6158117ec5ddf4299e` (built with `rustc 1.98.1`, `wasm32v1-none`, Stellar CLI `30.0.1`, `--locked --meta source_sha256=84fd900e… --meta bldopt=--locked`).
- **Stellar Registry**: `unverified/linkora-social` Wasm `0.1.0`; Registry contract `CDBL7MNO7UI5OAAIC67UIWKQ4P3S6RVQSFCQXUHUW6TOFCXSYRPNHY4S`. On-chain lookups: `fetch_contract_id("linkora-social")` and `fetch_hash("linkora-social", "0.1.0")` take the **bare** name without `unverified/` or version suffix. The `unverified/` prefix on web URLs is expected (no DNS domain attestation).
- **XLM SAC testnet**: `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC` (classic account XLM balance IS its SAC balance — no wrapping step).

## Contract v2 ABI (see `contracts/linkora-social/src/lib.rs`)
- `tip(from, to, token, post_id: String, amount: i128 stroops, message: String) -> u64` — `from.require_auth()`, atomic `token::Client` transfers `net` to `to` and `fee` to `treasury` inside the invocation. Never send a second Horizon payment after `tip` succeeds.
- `tip_handle(from, handle, token, post_id, amount, message) -> u64` — resolves `handle` on-chain then calls same internal `do_tip`.
- `register_handle(owner, handle)` — handle regex `^[a-z][a-z0-9_]{2,19}$`; one handle per address (`AlreadyHasHandle` #10 on different re-register, idempotent on same handle; `HandleTaken` #9 if claimed).
- Limits: `post_id` 1–128 chars, `message` ≤280 chars; `MAX_FEE_BPS = 500` (5%), deployed `fee_bps = 50` (0.5%). Fee formula: `fee = amount * fee_bps / 10000`, `net = amount - fee`. `post_tip_total` is gross; `creator_earned` is net.
- Admin functions: `set_fee_bps(caller, fee_bps)`, `upgrade(caller, new_wasm_hash)` — both check `caller == config.admin` + `caller.require_auth()`. Init is `__constructor(admin, treasury, fee_bps)` at deploy.

## Toolchain & environment (this machine & general)
- Prepend in shells on the dev machine: `export PATH="$HOME/.local/bin:$HOME/.nvm/versions/node/v22.23.5/bin:$PATH"` (Node `22.23.5`, Stellar CLI `30.0.1`, `stellar-registry` plugin).
- Use `corepack pnpm` for pnpm. At repo root this resolves `pnpm@11.24.0` (from root `packageManager`); inside `linkora-socials-backend/` corepack resolves `pnpm@8.15.0` from its `packageManager`.
- **IPv6 / Happy Eyeballs gotcha on this machine**: Node can throw `AggregateError (connect ETIMEDOUT / ENETUNREACH)` or `fetch failed` against Cloudflare/Horizon endpoints unless `--dns-result-order=ipv4first` is set and `net.setDefaultAutoSelectFamily(false)` is called. `demo/chain.mjs` handles both automatically (`ensureIpv4First()` re-execs entrypoint once with `LINKORA_IPV4_REEXEC=1` guard; module top-level disables `autoSelectFamily`). For `curl` to external HTTPS endpoints use `curl -4`. For NestJS `start:dev` on flaky hosts use `NODE_OPTIONS=--dns-result-order=ipv4first corepack pnpm start:dev`.

## Commands & checks
- **Judge demo (no secrets/MongoDB/Rust needed)**:
  - `cd demo && npm install && npm run demo` (or root: `npm run demo:setup && npm run demo`)
  - Dashboard: `npm run demo:dashboard` → `http://localhost:3737` (`PORT`, `BIND_HOST` env). `POST /api/tip` body is `{ "handle": "linkora", "amount": 1.25, "postId": "...", "message": "..." }` with `amount` in **XLM (0.5–100)**.
  - Pure-Node provenance & live state verify: `npm run demo:verify` (pass `-- --rebuild` for clean-room byte-identical Wasm rebuild).
  - Backend service live verify: build backend first, then `npm run demo:verify:backend` (runs compiled `StellarService.recordTipOnChain` from `dist/` directly — no MongoDB needed).
- **Contract**: `cd contracts/linkora-social && cargo test --locked` (16 tests). Build: `bash scripts/build-contract.sh`. Full provenance: `bash scripts/verify-build.sh`.
- **Mobile (root)**: `corepack pnpm install --ignore-scripts`, `pnpm type-check` (`tsc --noEmit` — passes 0 errors), `pnpm start`. Root `tsconfig.json` excludes `node_modules`, `programs`, `linkora-socials-backend`, `contracts`, `demo`.
  - Known missing configs: root has **no ESLint config file** and **no Jest config file** even though `lint`/`test` scripts exist. `ts-node` is **not** in root devDeps (translation scripts use it).
- **Backend** (`linkora-socials-backend/`):
  - Install: `corepack pnpm install` (inside `linkora-socials-backend/`).
  - Build: `cd linkora-socials-backend/apps/backend && corepack pnpm build` (`nest build` — passes 0 errors). Output goes to `apps/backend/dist/src/...` (note `dist/src` layout, not `dist/`).
  - Dev server: `cd apps/backend && cp .env.example .env` (set `MONGODB_URI`, random `JWT_SECRET`, random 32-byte hex `ENCRYPTION_KEY`, SMTP creds for signup codes) → `corepack pnpm start:dev`. Global prefix `api`, port `3000`, CORS enabled, 50mb JSON limit.

## Stellar SDK & Soroban RPC gotchas (important — do not regress)
- **SDK versions differ**: backend uses `@stellar/stellar-sdk` **13.3.0** (`Asset.native().contractId(passphrase)`, `prepared.hash()` is a **method** returning `Buffer` → `.toString('hex')`). `demo/` uses **17.5.0** (`scValToNative`, native `BigInt` returns via `contract.call` + `simulateTransaction`).
- **SDK 13 `server.getTransaction()` is broken on modern ledgers**: its `TransactionMeta` XDR parser throws `Bad union switch: 4` on post-Protocol-23 ledgers even when status is `SUCCESS`. Backend therefore uses `StellarService.getConfirmedSorobanTxStatus(txHash)` which polls **raw JSON-RPC `getTransaction` `result.status`** (`SUCCESS`/`FAILED`/`NOT_FOUND`) via `fetch` and cross-checks Horizon `tx.successful`. Do NOT replace this with `server.getTransaction()`.
- **Double-payment safety in `PostsService.tipPost`**: Soroban first (`recordTipOnChain`); on success set `signature = contractTxHash`, `txMode = 'soroban'`, persist `contractTxHash`, and **skip** Horizon `sendTransaction`. Horizon payment (`txMode = 'horizon-fallback'`) only runs when Soroban was disabled, never included (`send.status === 'ERROR'`), or confirmed `FAILED` on-chain. If submission outcome is uncertain (`not_found` without `sorobanTxFailed`), throw `ServiceUnavailableException` (503) rather than risk double-charging the tipper.
- **Soroban RPC `getEvents`**: bounded ledger windows — `getRecentTipEvents` in `demo/chain.mjs` pages from `latest - 30_000` (up to 40 pages / 500 events), handles repeated/cursor-stalled pages at chain tip, and dedupes by event `id`.
- **Stellar Registry deploy/upgrade metadata**: `stellar contract build --locked --meta source_sha256=… --meta bldopt=--locked` embeds `contractmetav0` key/value entries — verified by `demo/chain.mjs` `parseContractMeta` / `verifyOnChainCode`.
- **Non-XLM tip tokens**: contract `token: Address` arg defaults to native XLM SAC in backend (`Asset.native().contractId(...)`) and mobile (`EXPO_PUBLIC_TIP_TOKEN_CONTRACT`). Non-native SEP-41 tokens require tipper balance/trustline.

## Secrets & git hygiene
- `.env` and `.env*.local` are gitignored (`.env.example` is tracked). Never commit `~/.config/stellar/identity/*.toml` (outside repo — never copy into repo or print `S…` seeds).
- Root `.gitignore` ignores `node_modules/` (matches at any depth), `target/`, `dist/`, `.next/`, `.turbo/`, `.expo/`, `.env`, `.env*.local`, `*.log`. `.env.example` IS committed (contains placeholders + all-zero `ENCRYPTION_KEY` dev placeholder — documented in README).
- Root Expo `package.json` keeps `"private": true` (standard for Expo apps to prevent accidental npm publish) alongside `"license": "MIT"`. Whole repo is MIT (`LICENSE` at root and in `linkora-socials-backend/`).

## Conventions
- Mobile: path alias `@/*` (`tsconfig.json`), NativeWind/Tailwind classes, TanStack Query in `hooks/`, `ApiClient` in `lib/api.ts` attaching `Bearer` token and prefixing `EXPO_PUBLIC_API_URL`. Keep i18n keys in sync across `locales/*.json` (12 languages).
- Honesty rule for docs/PRs: only claim work from Dec 14–29, 2026 as hackathon work (see README "Hackathon Scope" section). Always disclose custodial backend key signing, Horizon fallback behavior, and mocked pre-existing services (`encrypt.ts` FHE mock, `ika.ts` mock, synthetic post-token IDs, mini-app game/swap simulations).

## x402 Agent Payments module (added Dec 28, 2026)

- **Backend:** `linkora-socials-backend/apps/backend/src/modules/creators/`
  - `creators.service.ts` — calls `server.simulateTransaction()` for three Soroban read-only views (`creator_earned`, `creator_tip_count`, `handle_of`) in parallel. Uses a random keypair as dummy source account (simulation only; no signing needed). Returns `CreatorStats`.
  - `x402.middleware.ts` — NestJS middleware implementing HTTP 402 challenge/response. `X402_DEMO_MODE=true` (default) skips on-chain settlement and accepts any non-trivial base64 header. `X402_DEMO_MODE=false` calls the facilitator `/verify` endpoint. Key env vars: `X402_PRICE_STROOPS`, `X402_PAY_TO_ADDRESS`, `X402_PAYMENT_TOKEN`, `X402_FACILITATOR_URL`, `X402_DEMO_MODE`.
  - `creators.controller.ts` — `GET /api/creators/:address/stats` (x402-gated) and `GET /api/creators/x402/info` (free discovery).
  - `creators.module.ts` — registers middleware only on `creators/*/stats` (not on the info route).
  - `app.module.ts` — imports `CreatorsModule`.
- **Demo:** `demo/agent.mjs` — 6-step agent demo (discover → probe 402 → fund → build auth entry → retry with header → display stats). Run with `npm run demo:agent` (backend must be running). Falls back to demo token if Soroban RPC is unreachable.
- **Root script:** `npm run demo:agent` added to root `package.json`.
- **x402 SDK note:** `@x402/stellar` npm package exists but was not added as a backend dependency to avoid a pnpm lockfile conflict with stellar-sdk 13.3.0. The middleware is hand-implemented and compatible with any x402 v1 facilitator. For production, install `@x402/stellar` from the separate `linkora-socials-backend/` pnpm workspace.

## Smart Account Kit / Passkey signing (added Dec 28, 2026)

- **Mobile:** `services/passkey-signing.ts`
  - `PasskeySigningService.tipWithPasskey(params, custodialFallback)` — tries passkey signing via `@stellar/smart-account-kit`, falls back to custodial on any error.
  - `PasskeySigningService.getOrCreateSmartAccount()` — triggers WebAuthn `connectWallet()` flow.
  - `PasskeySigningService.isAvailable()` — checks for `navigator.credentials.create` (false in Expo Go, true in a dev build with a native WebAuthn module).
  - Feature-flagged: `EXPO_PUBLIC_PASSKEY_ENABLED=false` by default. All SDK imports are dynamic (`await import(...)`) so the bundle compiles and the app functions even without `@stellar/smart-account-kit` installed.
  - **To fully enable:** install `@stellar/smart-account-kit`, add a React Native WebAuthn native module, set `EXPO_PUBLIC_PASSKEY_ENABLED=true`, set `EXPO_PUBLIC_OZ_RELAYER_API_KEY`.
- **New env vars (mobile `.env.example`):** `EXPO_PUBLIC_PASSKEY_ENABLED`, `EXPO_PUBLIC_OZ_RELAYER_API_KEY`, `EXPO_PUBLIC_OZ_RELAYER_URL`.
- **New env vars (backend `.env.example`):** `X402_PRICE_STROOPS`, `X402_PAYMENT_TOKEN`, `X402_PAY_TO_ADDRESS`, `X402_FACILITATOR_URL`, `X402_DEMO_MODE`.
