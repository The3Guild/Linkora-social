# Linkora Social — Atomic Soroban Tipping & Creator Handles on Stellar

Built for **[Stellar Hacks: Full Orbit](https://dorahacks.io/)** · MIT License · Stellar Testnet · Soroban SDK 22

[![CI](https://github.com/The3Guild/Linkora-social/actions/workflows/ci.yml/badge.svg)](https://github.com/The3Guild/Linkora-social/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

Linkora Social is an on-chain social tipping and creator-handle primitive for Stellar, paired with a working NestJS API and Expo/React Native social app integration.

Fans tip creators by **human-readable handle (`@alice`) or `G…` address**, in **XLM (via its Stellar Asset Contract) or any SEP-41 token**, with the **entire payment, protocol fee, and immutable receipt executed atomically inside one Soroban invocation**. Anyone can verify both the tips and the exact Wasm binary running on-chain against the published source code in this repo.

---

## ⚡ Judge Quickstart — One Command, Live Testnet

**Only prerequisite: Node.js ≥ 22.12 and internet access.**
No Rust, Docker, MongoDB, wallet extension, secret key, Expo install, or backend server is needed to run the core demo. All demo keypairs are fresh, ephemeral, generated in memory, and funded by Stellar Friendbot. **Every transaction is real on Stellar testnet — nothing is simulated.**

### Option A — from a fresh clone (`demo/`)

```bash
git clone https://github.com/The3Guild/Linkora-social.git
cd Linkora-social/demo
npm install
npm run demo
```

### Option B — from repository root (pnpm or npm)

```bash
npm run demo:setup     # runs `npm --prefix demo install`
npm run demo           # end-to-end CLI demo with on-chain assertions
```

In ~1–2 minutes `npm run demo` prints green `✓` checks and Stellar Expert links after:
1. Verifying the deployed Wasm sha256, Stellar Registry package/version/hash, and embedded `source_sha256` provenance metadata.
2. Creating two fresh testnet keypairs (creator + tipper), funding them via Friendbot, and registering a new handle `@orbit_xxxx` on-chain.
3. Sending a **12 XLM `tip`** and an **8 XLM `tip_handle`** — asserting exact SAC balance deltas, treasury fee split (0.5%), `creator_earned`, `post_tip_total`, and `get_tip` immutable receipts.
4. Proving negative cases revert without moving funds (`amount = 0`, self-tip).
5. Finding the `tip` events via Soroban RPC `getEvents`.

### More one-command demos (after `npm run demo:setup`)

| Command | What judges see | Extra requirements |
| --- | --- | --- |
| `npm run demo:dashboard` | Interactive local web dashboard at **http://localhost:3737** — live contract state, RPC `tip` events, handle lookup, and a form to **send real testnet tips to any handle** (`@linkora` or the handle you just registered in `npm run demo`) without installing a wallet. Click through to Stellar Expert. | None (Node 22+ only) |
| `npm run demo:verify` | Pure-Node checks (on-chain Wasm hash, Stellar Registry contract ID & Wasm hash, `contractmetav0` source hash, repo archive hash, live tips & RPC events) — **plus**, if Stellar CLI is detected on `PATH` or `~/.local/bin`, an automatic clean-room byte-identical Wasm rebuild. Without Stellar CLI it skips only the rebuild step and passes the pure-Node checks. | None (pure-Node checks); Stellar CLI `30.0.1` + Rust `1.98.1` for the rebuild step |
| `npm run demo:verify -- --rebuild` | Same command, explicitly requiring the clean-room extraction of `contracts/artifacts/linkora-social-source.tar.gz`, recompilation with `--locked`, and byte-for-byte comparison against the Wasm deployed on testnet (fails if toolchain missing or Wasm differs). | Rust `1.98.1` + `wasm32v1-none` + Stellar CLI `30.0.1` |
| `npm run test:contract` | 16 Soroban Rust unit tests (happy paths, auth, fees, handles, caps, errors, TTL/storage, upgrades). | Rust toolchain + `cargo` |
| `npm run verify:contract` | Shell equivalent of clean rebuild + `stellar contract fetch` + `cmp` against on-chain Wasm. | Rust + Stellar CLI `30.0.1` |
| `npm run demo:verify:backend` | Loads the compiled **NestJS `StellarService`** directly in Node and calls its real `recordTipOnChain()` method — proving the backend settles real atomic Soroban `tip()` transactions (no MongoDB/HTTP server needed). | Build backend first (below) |
| `npm run demo:agent` | 6-step **x402 agent demo**: an AI agent discovers the payment-gated creator stats endpoint, receives an HTTP 402 challenge, funds an ephemeral keypair, builds a real Soroban SAC `transfer()` auth entry, retries with `X-Payment-Signature`, and prints live on-chain creator stats. | Backend running on `:3000` (`corepack pnpm start:dev`) |

To run the backend-code verifier (`npm run demo:verify:backend`):

```bash
cd linkora-socials-backend
corepack pnpm install
cd apps/backend
corepack pnpm build
cd ../../../demo
npm run verify:backend
```

See [`demo/README.md`](demo/README.md) for dashboard API details, curl examples, env overrides, and the IPv6/Happy-Eyeballs network workaround built into the demo.

**DoraHacks / judge packet:** [`docs/SUBMISSION.md`](docs/SUBMISSION.md) contains ready-to-paste BUIDL copy, a rubric-to-evidence map, and a 10-minute judge walkthrough.

---

## Live Deployment & Verifiable On-Chain Evidence (Stellar Testnet)

| Item | Value / Link |
| --- | --- |
| **Contract ID (v2)** | `CBLY4CTFEXNRDZQRJ67WMCXEP36SVD73T6L6FGWYBXQ5HWX5POSPDTWU` |
| **Stellar Expert (contract)** | https://stellar.expert/explorer/testnet/contract/CBLY4CTFEXNRDZQRJ67WMCXEP36SVD73T6L6FGWYBXQ5HWX5POSPDTWU |
| **Stellar Registry package** | `unverified/linkora-social` (Wasm version `0.1.0`) |
| **Stellar Registry web (contract)** | https://testnet.rgstry.xyz/contracts/unverified/linkora-social |
| **Stellar Registry web (Wasm)** | https://testnet.rgstry.xyz/wasms/unverified/linkora-social/v/0.1.0 |
| **Registry contract (testnet)** | `CDBL7MNO7UI5OAAIC67UIWKQ4P3S6RVQSFCQXUHUW6TOFCXSYRPNHY4S` |
| **Wasm sha256 (on-chain executable)** | `fe76f71bd20a254649bfe20117bc951ded69d8ff435e8f6158117ec5ddf4299e` (12,345 bytes) |
| **Source tarball sha256 (`source_sha256`)** | `84fd900e768f6ee2e49c10d4756e3df82d8dca562f922dffa619ab34b4540362` (`contracts/artifacts/linkora-social-source.tar.gz`) |
| **Protocol fee / max fee** | Deployed `fee_bps = 50` (**0.5%**); hard cap in code `MAX_FEE_BPS = 500` (**5%**) |
| **Treasury / admin** | `GBPONAGI55WMCMZFU2XIAY6IOV72G4BA2YYHWVJL7BEJKFG6SMEYOUEC` |
| **Native XLM SAC (testnet)** | `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC` |
| **Registered reference handle** | `@linkora` → `GAGJPEUZAF52HMG2ZND2FN44UCZ3BG7HXYJJW6PWEG3DXJG2O4VEY6UA` |

### Reference transactions (verifiable right now on Stellar Expert)

| Action | Transaction hash | Link |
| --- | --- | --- |
| Contract deploy (`__constructor` admin, treasury, 50 bps) | `ac89419e313752b2f682d60208dc89063f356694033a819f8fac4b093932d1d3` | [open](https://stellar.expert/explorer/testnet/tx/ac89419e313752b2f682d60208dc89063f356694033a819f8fac4b093932d1d3) |
| Publish Wasm `0.1.0` to Stellar Registry | `1d2650e7b4023cbb98de66c6d20649a053441f0a7c8607b3b1505776a1cc201b` | [open](https://stellar.expert/explorer/testnet/tx/1d2650e7b4023cbb98de66c6d20649a053441f0a7c8607b3b1505776a1cc201b) |
| `register_handle("linkora")` | `2803fe3fcd4ba63255f81217ee9723ed08207a9925a14bcf9677f8e60304a833` | [open](https://stellar.expert/explorer/testnet/tx/2803fe3fcd4ba63255f81217ee9723ed08207a9925a14bcf9677f8e60304a833) |
| `tip` — 25 XLM to creator | `ed450bf7407a48db3ce06277b9b943fb919b159406932e75d7c758e1f437b917` | [open](https://stellar.expert/explorer/testnet/tx/ed450bf7407a48db3ce06277b9b943fb919b159406932e75d7c758e1f437b917) |
| `tip_handle` — 15 XLM to `@linkora` | `e9069f645945b0b583c01f659d0d235b0b84eae57e99636290e2f22aaee0942a` | [open](https://stellar.expert/explorer/testnet/tx/e9069f645945b0b583c01f659d0d235b0b84eae57e99636290e2f22aaee0942a) |
| Dashboard `tip_handle` — 1.25 XLM (`@linkora`) | `2d6642fcfc58edb8d70d9c5cecb3e6dee2bc45a6a97e246a7cb8eb788d888b61` | [open](https://stellar.expert/explorer/testnet/tx/2d6642fcfc58edb8d70d9c5cecb3e6dee2bc45a6a97e246a7cb8eb788d888b61) |
| NestJS `StellarService.recordTipOnChain` — 2.5 XLM (`tip` #12) | `57ea55371d414c4ff5c95c89b388dab72d309c6da9632ac68c20141abee75a4b` | [open](https://stellar.expert/explorer/testnet/tx/57ea55371d414c4ff5c95c89b388dab72d309c6da9632ac68c20141abee75a4b) |

> **Why does the Registry URL contain `unverified/`?**
> In Stellar Registry, the `unverified/` namespace means the publisher did **not** attach a verified DNS domain (`stellar.toml`) or GitHub repository ownership attestation. It does **not** mean the Wasm code is unknown or unverifiable: the Wasm binary on-chain has sha256 `fe76f71b…299e`, the Registry contract records that exact hash for `linkora-social` `0.1.0`, and the Wasm's SEP-46/SEP-58 `contractmetav0` metadata embeds `source_sha256` of our committed source archive. `npm run demo:verify` proves all of these match cryptographically — and `npm run verify:contract` (or `-- --rebuild`) proves the archive compiles **byte-for-byte** into the deployed Wasm.

---

## What It Does & Who It's For

- **Creators on Stellar-based social apps** who want portable, self-sovereign payment handles (`@alice`) and public, verifiable tip earnings instead of opaque platform balances.
- **Fans / tippers** who want to send a tip in one atomic transaction to a memorable handle — without pasting a 56-character `G…` address, without memo errors, and without trusting a backend promise that a payment "will be sent later".
- **Developers building social apps on Stellar** who can call `tip` / `tip_handle` directly from any client (CLI, mobile wallet, server, or another contract) and read composable on-chain stats (`creator_earned`, `post_tip_total`, `get_tip`) for leaderboards, badges, or revenue dashboards.

### Why this is different from "backend sends XLM, then saves tx hash in MongoDB"

1. **Atomic value movement inside the contract**: `tip` and `tip_handle` invoke `token::Client::transfer` directly inside the Soroban call. Either the transfers, fee routing, `TipRecord` write, counters, and `tip` event all happen, or nothing happens. There is no window where a tip is recorded in a database but never paid on-chain.
2. **On-chain human handles with immutable ownership per address**: handles (`^[a-z][a-z0-9_]{2,19}$`, 3–20 chars, starting with a lowercase letter) are first-come-first-served. An address can hold at most one handle (re-registering the *same* handle is idempotent), preventing address-handle squatting swaps and confusion. `tip_handle` resolves the handle inside the contract — no off-chain lookup trust.
3. **Any SEP-41 token or native XLM via one interface**: pass the native XLM Stellar Asset Contract (`CDLZFC…YSC` on testnet) — classic XLM accounts already hold SAC balances, so no wrapping transaction or trustline is needed — or pass any other token contract address (`LINKORA_TIP_TOKEN_CONTRACT` / `EXPO_PUBLIC_TIP_TOKEN_CONTRACT`).
4. **Governance-bounded fees**: admin can change `fee_bps`, but **the contract itself rejects any fee above 5% (`MAX_FEE_BPS = 500`)** — even after an upgrade to the admin logic, users can verify `fee_bps` on-chain before tipping.
5. **Source-to-binary provenance**: SEP-46/SEP-58 metadata (`contractmetav0`) records `source_sha256`, `bldopt=--locked`, compiler (`rustc 1.98.1`), SDK (`soroban-sdk 22.0.11`), and CLI (`stellar 30.0.1`) versions; we also publish the exact source tarball and prove a byte-identical rebuild.

---

## Contract Reference (`contracts/linkora-social/src/lib.rs`)

### Functions

| Function | Auth | Returns | Notes |
| --- | --- | --- | --- |
| `__constructor(admin: Address, treasury: Address, fee_bps: u32)` | Deployer (atomic at deploy) | `()` | Runs once at deployment — no front-runnable `initialize()`. Rejects `fee_bps > 500`. |
| `tip(from: Address, to: Address, token: Address, post_id: String, amount: i128, message: String)` | `from.require_auth()` | `u64` (`tip_id`) | Transfers `net` to `to` and `fee` to `treasury` atomically. Rejects self-tip, `amount <= 0`, `net <= 0`, bad `post_id`/`message`. |
| `tip_handle(from: Address, handle: String, token: Address, post_id: String, amount: i128, message: String)` | `from.require_auth()` | `u64` (`tip_id`) | Resolves `handle` on-chain (`HandleNotFound` if unregistered), then runs identical `do_tip` logic. |
| `register_handle(owner: Address, handle: String)` | `owner.require_auth()` | `()` | Idempotent for same `(owner, handle)`; `HandleTaken` if owned by another address; `AlreadyHasHandle` if owner already has a different handle. |
| `resolve_handle(handle: String)` | None (read-only) | `Option<Address>` | Reverse lookup `handle → address`. |
| `handle_of(owner: Address)` | None (read-only) | `Option<String>` | Forward lookup `address → handle`. |
| `get_tip(id: u64)` | None (read-only, extends TTL) | `Option<TipRecord>` | Immutable tip receipt (`id`, `from`, `to`, `token`, `post_id`, `amount`, `fee`, `net`, `message`, `timestamp`). |
| `tip_count()` | None (read-only) | `u64` | Global sequential tip counter (last issued `tip_id`). |
| `post_tip_count(post_id: String)` / `post_tip_total(post_id: String, token: Address)` | None (read-only) | `u64` / `i128` | Gross tip count and gross volume per post & token (`post_id` 1–128 chars). |
| `creator_earned(creator: Address, token: Address)` / `creator_tip_count(creator: Address)` | None (read-only) | `i128` / `u64` | Cumulative **net** XLM/token earnings and number of tips received. |
| `get_config()` / `max_fee_bps()` | None (read-only) | `Config` / `u32` | `{ admin, treasury, fee_bps }` and `500`. |
| `set_fee_bps(caller: Address, fee_bps: u32)` | `caller.require_auth()`, must be `admin` | `()` | Updates `fee_bps`, still capped at `MAX_FEE_BPS = 500`. |
| `upgrade(caller: Address, new_wasm_hash: BytesN<32>)` | `caller.require_auth()`, must be `admin` | `()` | Admin-gated in-place Wasm upgrade (`update_current_contract_wasm`). Storage layout is unchanged by upgrades. |

### Fee math (integer arithmetic in stroops/base units, no float)

```
fee = (amount * fee_bps) / 10_000      // floor division
net = amount - fee                     // must be > 0
```

For deployed `fee_bps = 50` (0.5%), a `10 XLM` (`100,000,000` stroops) tip transfers `9.95 XLM` (`99,500,000` stroops) to the creator and `0.05 XLM` (`500,000` stroops) to the treasury in the same invocation. `post_tip_total` and `TipRecord.amount` track **gross** volume; `creator_earned` tracks **net** received.

### Error codes

`1` `AlreadyInitialized`, `2` `NotInitialized`, `3` `Unauthorized`, `4` `InvalidAmount`, `5` `SelfTip`, `6` `InvalidPostId`, `7` `MessageTooLong` (max 280 chars), `8` `InvalidHandle`, `9` `HandleTaken`, `10` `AlreadyHasHandle`, `11` `HandleNotFound`, `12` `InvalidFeeBps`.

### Storage & TTL design

- **Instance storage**: `Config`, `TipCount` — TTL bumped on every write when below 30 days (extended to ~90 days).
- **Persistent storage**: `Tip(id)`, `PostTipCount(post_id)`, `PostTipTotal(post_id, token)`, `CreatorEarned(creator, token)`, `CreatorTipCount(creator)`, `HandleOwner(handle)`, `OwnerHandle(owner)` — TTL extended to ~90 days when below 30 days on writes (and on `get_tip` reads).
- **Events**: `tip` with topics `(symbol_short!("tip"), from, to)` and data `(count, token, post_id, amount, fee, net)`; `handle` with topics `(symbol_short!("handle"), owner)` and data `handle`.

---

## App & Backend Integration (v2 Soroban flow)

```
Expo app (Tip modal / post screen)
   │  POST /api/posts/:id/tip  { amount, message }   (JWT Bearer)
   ▼
NestJS PostsService.tipPost
   │  1. Soroban first: StellarService.recordTipOnChain(...)
   │     └─ builds & simulates `tip(from, to, token, post_id, amount, message)`
   │     └─ signs with tipper custodial key, submits to Soroban RPC, polls status
   │     └─ on SUCCESS: signature = contractTxHash, txMode = "soroban"
   │        → SKIPS Horizon payment completely (no double pay)
   │  2. Safety on ambiguous submission errors/timeouts:
   │     └─ looks up expected tx hash via raw RPC getTransaction + Horizon
   │     └─ if chain status SUCCESS: still records Soroban tx, skips Horizon
   │     └─ if chain status NOT_FOUND / uncertain: returns 503 (refuses to double-pay)
   │  3. Horizon fallback (only if Soroban not submitted / definitely failed, or disabled):
   │     └─ StellarService.sendTransaction(...) → txMode = "horizon-fallback"
   ▼
MongoDB `Tip` record (signature, txMode, contractTxHash) + post tip counters
   │
   ▼
Expo `TipSuccessModal` — shows txMode:
   • "Soroban atomic tip" (with contract ID, Stellar Expert tx & contract links, Stellar Registry link)
   • "Classic Horizon payment (fallback)" (explicitly labeled as not a contract receipt)
```

### Important details for reviewers

- **SDK 13 XDR parser workaround**: the backend uses `@stellar/stellar-sdk@13.3.0`. Its `server.getTransaction()` parser throws `Bad union switch: 4` on post-Protocol-23 `TransactionMeta` XDR **even for successful transactions**. We therefore compute `expectedHash = prepared.hash().toString('hex')` locally and poll status via raw JSON-RPC `getTransaction` (`result.status` string, cross-checked with Horizon `successful`) in `StellarService.getConfirmedSorobanTxStatus`. Without this, a successful Soroban tip would look "failed" and trigger a Horizon double payment.
- **Double-payment safety**: `sendTransaction` only falls back to Horizon when the Soroban transaction was definitively *not* included (`send.status === 'ERROR'`) or *failed* on-chain (atomic rollback — no tokens moved). Uncertain status refuses to send a second payment.
- **Custodial model in the full app (unlike the trustless CLI demo)**: the Expo app talks to our NestJS backend, which stores user Stellar secret keys encrypted with AES-256-CBC (`ENCRYPTION_KEY`) and signs on their behalf. In contrast, `demo/cli.mjs`, `demo/dashboard.mjs`, and `demo/verify-backend.mjs` never touch user funds — they create ephemeral keypairs in memory. A natural next step is wiring the mobile app to sign Soroban transactions directly with a non-custodial wallet (e.g. Freighter/WalletConnect/xBull) instead of custodial keys.
- **Soroban events on mobile**: `services/stellar-social.ts` `buildTipProof` formats the verification proof and links for the UI; `lib/stellar.ts` exposes contract ID, XLM SAC, RPC URL, and Registry URLs to the client.

---

## Hackathon Scope: What Was Built Dec 14–29, 2026 vs. Pre-existing Code

Stellar Hacks rules score only work done during the hackathon window. This repository combines our hackathon Soroban primitive and integration with an existing social app codebase. Here is the honest split.

### Built for Full Orbit (Dec 14–29, 2026) — claimed for judging

- **Soroban contract v2 (`contracts/linkora-social/`)**: complete `linkora-social` contract (`tip`, `tip_handle`, `register_handle`, all read views, `set_fee_bps`, `upgrade`, `__constructor`, TTL logic, events, 12 typed errors, `TipRecord`), 16 unit tests (`src/test.rs`), `Cargo.lock` locked release profile (`opt-level = "z"`, LTO, strip symbols).
- **Testnet deployment & Stellar Registry publication**: deployed via Stellar Registry to `CBLY4CTFEXNRDZQRJ67WMCXEP36SVD73T6L6FGWYBXQ5HWX5POSPDTWU`, published `unverified/linkora-social` v`0.1.0`, reference handle `@linkora` and reference on-chain tips. (An earlier v1 contract `CDARW5TQ6HE4IMZWKFPFWTPV4GW5XHGYQGF647SLSTRGOYY6AXDTS6FZ` was deployed mid-hackathon and is **superseded** by v2; nothing active references v1.)
- **Provenance & reproducible build artifacts**: `contracts/artifacts/linkora-social-source.tar.gz` (immutable published source archive, hash embedded on-chain), `scripts/build-contract.sh`, `scripts/verify-build.sh`.
- **Entire `demo/` suite**: `cli.mjs`, `dashboard.mjs`, `verify.mjs`, `verify-backend.mjs`, `chain.mjs`, `config.mjs`.
- **Backend Soroban v2 settlement & safety**: `linkora-socials-backend/apps/backend/src/modules/stellar/stellar.service.ts` v2 `recordTipOnChain`, `getTipTokenContractId`, `getLinkoraContractId`, `getConfirmedSorobanTxStatus`, `retryRpc`, double-payment protections; `posts.service.ts` `tipPost` Soroban-first orchestration with `txMode`/`contractTxHash` persistence (`tip.schema.ts` `txMode` field); `.env.example` Soroban vars and `render.yaml` contract env vars.
- **Mobile Soroban v2 UI & typing**: `lib/stellar.ts` contract/SAC/Registry config, `services/stellar-social.ts` `buildTipProof` rewrite, `components/feed/TipSuccessModal.tsx` atomic-vs-fallback receipt UI + Stellar Registry links, typed `TipPostResponse` in `lib/api.ts`, typed `hooks/usePosts.ts`, updated `app/(tabs)/feed.tsx` and `app/post/[id].tsx`, plus TypeScript hygiene fixes (`@types/node`, `@react-navigation/bottom-tabs`, `tsconfig.json` excludes) so root `tsc --noEmit` passes with 0 errors.
- **Open-source release packaging**: MIT `LICENSE` (and MIT licensing across the included backend/landing packages), `.gitignore` hardening, GitHub Actions CI, README/demo README/AGENTS docs, and moving historical pre-hackathon status markdown files into `docs/archive/`.

### Pre-existing Linkora codebase (before Dec 14, 2026) — NOT claimed for hackathon scoring

- Expo Router mobile screens and navigation (`app/(tabs)/`, auth flows, wallet screens, chats, mini-apps screens, settings, biometrics/2FA screens), NativeWind styling, Zustand theme store, TanStack Query setup, i18n with 12 locale files, Pusher chat client integration, Cloudinary image upload flow.
- NestJS application scaffold and non-tip modules: `auth` (signup/signin/JWT/2FA/email verification/password reset), `users`, `follows`, `posts` CRUD/likes/comments (except the `tipPost` orchestration above), `chats`, `payments`, `mini-apps`, `notifications`, `pusher`, `upload`, `email`, `firebase`, `waitlist`, `blockchain-monitor`, `keepalive`, `health`, `wallet` non-tip endpoints; Next.js landing page in `linkora-socials-backend/apps/landing`.
- Classic Horizon payment method `StellarService.sendTransaction` (retained as explicit fallback only) and AES-256-CBC wallet key encryption helpers.
- Pre-existing mocked/stub integrations documented in **Known Limitations** below (FHE `encrypt.ts`, Ika `ika.ts`, synthetic post-token IDs, mini-app games/swap). Historical status docs live in `docs/archive/` (see `docs/archive/README.md`).

---

## Reproducible Build & Source Provenance

### Exact toolchain used for the published Wasm

| Component | Version |
| --- | --- |
| Rust (`rustc`) | `1.98.1` (`rustup target add wasm32v1-none`) |
| Stellar CLI (`stellar`) | `30.0.1` (`f2a7b74175c34585f3b30a1abf42a2d41cbcc390`) |
| `soroban-sdk` | `22.0.11` (git rev `34f7f53ae31e0fd02aab436a9872e79fa671ca02`, pinned by `Cargo.lock`) |
| Build flags | `stellar contract build --locked --meta source_sha256=84fd900e768f6ee2e49c10d4756e3df82d8dca562f922dffa619ab34b4540362 --meta bldopt=--locked` |

Embedded `contractmetav0` metadata in the deployed Wasm (readable on-chain or via `demo/verify.mjs` `parseContractMeta`):

- `rsver=1.98.1`
- `rssdkver=22.0.11#34f7f53ae31e0fd02aab436a9872e79fa671ca02`
- `cliver=30.0.1#f2a7b74175c34585f3b30a1abf42a2d41cbcc390`
- `source_sha256=84fd900e768f6ee2e49c10d4756e3df82d8dca562f922dffa619ab34b4540362`
- `bldopt=--locked`

### Verify provenance in three ways

```bash
# 1. Pure Node (no Rust needed): checks on-chain executable sha256, Registry fetch_hash,
#    embedded source_sha256, repo tarball sha256, and live contract state.
npm run demo:verify

# 2. Full clean-room byte-identical rebuild (needs Rust 1.98.1 + Stellar CLI 30.0.1):
#    extracts contracts/artifacts/linkora-social-source.tar.gz into a temp dir,
#    compiles with --locked, fetches deployed Wasm from testnet, runs `cmp`.
bash scripts/verify-build.sh

# 3. Build from working tree and assert Wasm hash == deployed hash:
bash scripts/build-contract.sh
```

**Do not regenerate `contracts/artifacts/linkora-social-source.tar.gz`.** Its exact bytes (`sha256 = 84fd900e…0362`) are embedded in the deployed Wasm and published on-chain; re-tarring the same files with a different tar/gzip implementation produces different archive bytes. Both build scripts read its expected hash and never overwrite the committed archive. `verify.mjs` checks both the tarball hash and the clean-room build.

### Run contract unit tests

```bash
cd contracts/linkora-social
cargo test --locked
# Expected: test result: ok. 16 passed; 0 failed
```

---

## Running the Full Backend & Mobile App (Optional — not needed for judge demo)

The repository contains **two independent package roots** (intentionally kept separate so judges don't need to install 2 GB of Expo/RN dependencies to run the demo):

1. **Repository root**: Expo SDK 54 React Native app (`pnpm-workspace.yaml` only sets `allowBuilds.protobufjs`, `package-lock` not used — root uses `pnpm-lock.yaml`).
2. **`linkora-socials-backend/`**: separate pnpm monorepo with its own `pnpm-workspace.yaml` and `pnpm-lock.yaml` containing `apps/backend` (NestJS + MongoDB + Stellar) and `apps/landing` (Next.js 14). It is **not** part of the root pnpm workspace.

### 1. Backend (`linkora-socials-backend/apps/backend`)

Prerequisites: Node ≥ 22, `corepack` enabled (`corepack enable` or use `corepack pnpm …`), a MongoDB instance (local `mongod` or free MongoDB Atlas cluster).

```bash
cd linkora-socials-backend
corepack pnpm install
cd apps/backend
cp .env.example .env
```

Edit `apps/backend/.env`:

- Set `MONGODB_URI` to your MongoDB connection string.
- Set a strong random `JWT_SECRET` (e.g. `openssl rand -hex 32`).
- **Replace `ENCRYPTION_KEY`** (the committed `.env.example` has an all-zero placeholder) with a real random 32-byte hex key:
  `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`
- Leave `STELLAR_NETWORK=testnet`, `LINKORA_SOCIAL_CONTRACT_ID=CBLY4CTF…DTWU`, `SOROBAN_RPC_URL=https://soroban-testnet.stellar.org`, and `LINKORA_SOROBAN_TIPS_DISABLED=false`.
- For signup email verification codes, set `BREVO_API_KEY` (Brevo free tier) **or** `GMAIL_USER` + `GMAIL_APP_PASSWORD` (Google App Password). Without working SMTP credentials, signup verification emails will fail to deliver.
- Leave `BACKEND_SECRET` unset unless you have a specific funded backend admin key; user tips are signed with each user's own custodial wallet key.

Start the API (global prefix `/api`, listens on `0.0.0.0:${PORT:-3000}`, Swagger/docs not exposed — routes under `/api/...`):

```bash
# On hosts with flaky IPv6 routing, prefix NODE_OPTIONS:
NODE_OPTIONS=--dns-result-order=ipv4first corepack pnpm start:dev
# Production build + run:
corepack pnpm build && corepack pnpm start:prod
```

Verify it is up: `curl http://localhost:3000/api/health`.

### 2. Funding in-app user wallets for tips

Each user gets a custodial Stellar testnet wallet generated on signup. Before tipping in the app, the **tipper's `G…` wallet address must hold testnet XLM** (tips are paid from the user's wallet, not a house wallet). Fund it directly with Stellar Friendbot in a browser or curl:

```
https://friendbot.stellar.org?addr=<TIPPER_G_ADDRESS>
```

(Or call the app's authenticated mini-app airdrop endpoint `POST /api/mini-apps/airdrop/claim`.) Recipient creator accounts do **not** need to pre-fund or claim a trustline to receive native XLM tips. The protocol fee treasury and tipper wallet pay normal Stellar network fees from their XLM balances (tipper balance needs `amount + network_fee`; Soroban `tip` fee budget is `1,000,000` stroops = `0.1 XLM` max, with only the actual network fee charged).

### 3. Mobile app (Expo SDK 54, from repository root)

```bash
corepack pnpm install --ignore-scripts   # or: corepack pnpm install
cp .env.example .env
```

Edit `.env` so `EXPO_PUBLIC_API_URL` points to **your running backend** (not the public Render deployment, if you want to test your local v2 backend):
- Android emulator: `http://10.0.2.2:3000/api`
- Physical phone on same Wi-Fi (Expo Go / dev build): `http://<YOUR_COMPUTER_LAN_IP>:3000/api`
- iOS simulator / web: `http://localhost:3000/api`

Confirm these defaults are present (already in `.env.example`):
`EXPO_PUBLIC_STELLAR_NETWORK=testnet`, `EXPO_PUBLIC_LINKORA_SOCIAL_CONTRACT_ID=CBLY4CTFEXNRDZQRJ67WMCXEP36SVD73T6L6FGWYBXQ5HWX5POSPDTWU`, `EXPO_PUBLIC_TIP_TOKEN_CONTRACT=CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC`.

Run:

```bash
corepack pnpm start        # Expo dev server; scan QR with Expo Go or dev client
# Native builds (requires Android Studio / Xcode + prebuild):
corepack pnpm prebuild
corepack pnpm android      # or pnpm ios
```

`pnpm type-check` (`tsc --noEmit`) passes with **0 errors** on the root project.

### Testing an in-app tip end-to-end (manual API flow if you skip mobile UI)

1. Sign up two users via `POST /api/auth/signup` and complete email verification (`POST /api/auth/verify-email`) so they can `POST /api/auth/signin` and get JWTs.
2. Create a post as creator A: `POST /api/posts` with Bearer token of A.
3. Fund tipper B's `walletAddress` via Friendbot (URL above).
4. As tipper B, call `POST /api/posts/<POST_ID>/tip` with `{ "amount": 5, "message": "Full Orbit!" }`.
5. Response `data` includes `txMode: "soroban"`, `contractTxHash`, `contractId` (`CBLY4CTF…`), and `signature` equal to `contractTxHash`. Confirm on Stellar Expert: it will be an `invoke_host_function` call to `tip` on `CBLY4CTF…`, with two inner token transfers (net to creator, 0.5% fee to treasury), and a matching `get_tip` record on-chain. To exercise fallback mode deliberately, set `LINKORA_SOROBAN_TIPS_DISABLED=true` and restart the backend — response returns `txMode: "horizon-fallback"` (classic payment op, no `contractTxHash`).

### Environment Variable Reference (no secrets committed)

**Demo (`demo/`)** — optional overrides only; works with zero env vars:

| Variable | Purpose | Default |
| --- | --- | --- |
| `LINKORA_SOCIAL_CONTRACT_ID` | Target contract ID | `CBLY4CTFEXNRDZQRJ67WMCXEP36SVD73T6L6FGWYBXQ5HWX5POSPDTWU` |
| `LINKORA_TIP_TOKEN_CONTRACT` | Token contract for demo tips (tipper must hold non-XLM tokens) | Native XLM SAC `CDLZFC…YSC` |
| `SOROBAN_RPC_URL`, `STELLAR_HORIZON_URL`, `STELLAR_FRIENDBOT_URL` | Network endpoints | Official Stellar testnet endpoints |
| `PORT`, `BIND_HOST` (dashboard only) | Dashboard bind address | `3737`, `127.0.0.1` |

**Mobile (`.env` from root `.env.example`)** — `EXPO_PUBLIC_*` values are bundled into client JS; **never** put private keys or secrets here:

| Variable | Purpose |
| --- | --- |
| `EXPO_PUBLIC_API_URL` | Backend base URL including `/api` |
| `EXPO_PUBLIC_STELLAR_NETWORK` | `testnet` (default) or `public` |
| `EXPO_PUBLIC_STELLAR_HORIZON_URL` | Horizon endpoint |
| `EXPO_PUBLIC_SOROBAN_RPC_URL` | Soroban RPC endpoint |
| `EXPO_PUBLIC_LINKORA_SOCIAL_CONTRACT_ID` | v2 contract ID displayed/linked in tip receipts |
| `EXPO_PUBLIC_TIP_TOKEN_CONTRACT` | Token SAC contract (default native XLM SAC on testnet) |

Additional pre-existing mobile features read other `EXPO_PUBLIC_*` keys (e.g. Firebase config `EXPO_PUBLIC_FIREBASE_*` in `hooks/useNotifications.ts`, Cloudinary, Pusher key) — optional for core tipping.

**Backend (`linkora-socials-backend/apps/backend/.env` from `.env.example`)**:

| Variable | Purpose / notes |
| --- | --- |
| `MONGODB_URI` | MongoDB connection string (**required**) |
| `JWT_SECRET`, `JWT_EXPIRES_IN` | Auth signing secret (**change from placeholder**) and expiry |
| `STELLAR_NETWORK` | `testnet` (default) or `public` — must match contract deployment network |
| `STELLAR_HORIZON_URL`, `STELLAR_FRIENDBOT_URL` | Horizon & Friendbot URLs |
| `LINKORA_SOCIAL_CONTRACT_ID` | v2 Soroban contract ID (`CBLY4CTF…DTWU` default in code too) |
| `SOROBAN_RPC_URL` | Soroban RPC URL for submitting & simulating `tip` calls |
| `LINKORA_TIP_TOKEN_CONTRACT` | Optional token contract address; defaults to native XLM SAC for the active network (no trustline needed for XLM) |
| `LINKORA_SOROBAN_TIPS_DISABLED` | `"true"` forces classic Horizon fallback; default `false` |
| `ENCRYPTION_KEY` | 64-char hex (32 bytes) AES-256-CBC key for custodial user wallet secrets (**replace the all-zero placeholder**) |
| `BACKEND_SECRET` | Optional Stellar `S…` secret key for backend signer operations (leave empty unless needed; never commit real `.env`) |
| `BREVO_API_KEY`, `BREVO_SENDER_EMAIL`, `BREVO_SENDER_NAME` | Primary transactional email provider (signup codes) |
| `GMAIL_USER`, `GMAIL_APP_PASSWORD`, `GMAIL_FROM` | Gmail SMTP fallback when `BREVO_API_KEY` is unset |
| `PORT`, `NODE_ENV`, `API_URL` | Server port (`3000`), environment, public API URL |

Pre-existing optional integrations also read `PUSHER_*`, `FIREBASE_SERVICE_ACCOUNT` / Firebase env vars, and Cloudinary env vars (`CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_UPLOAD_PRESET`, etc.). All sensitive vars in `render.yaml` use `sync: false` (never hardcoded in the blueprint).

---

## Explicit Disclosures: Not Finished, Mocked, Simulated, or Known Limitations

"Anything judges can't confirm counts as not done." Here is what is **100% real and on-chain** vs. what is **custodial, off-chain, mocked, or unfinished**.

### 100% real on-chain (no mocks)

- Contract deployment, Stellar Registry Wasm publication, handle registration/resolution, `tip` and `tip_handle` SAC transfers & fee routing, `TipRecord` storage, counters, and contract events on **Stellar testnet** at `CBLY4CTFEXNRDZQRJ67WMCXEP36SVD73T6L6FGWYBXQ5HWX5POSPDTWU`.
- `demo/cli.mjs`, `demo/dashboard.mjs`, `demo/verify.mjs`, `demo/verify-backend.mjs` — all write operations are real signed transactions on testnet. (Read-only queries and negative revert tests use Soroban's standard `simulateTransaction` RPC endpoint and never claim those are on-chain ledger transactions.)
- In-app `POST /api/posts/:id/tip` **when `txMode === "soroban"`** settles a real atomic Soroban `tip` from the tipper's custodial wallet to the creator's wallet — verified independently by `npm run demo:verify:backend`.

### Custodial, fallback, testnet-only, or trust assumptions

| Area | Honest status |
| --- | --- |
| **Network** | **Stellar testnet only.** Not deployed to mainnet (`public` network). XLM has zero monetary value on testnet. |
| **App custody model** | Full-app tips go through our NestJS backend, which holds **custodial user secret keys** encrypted with server-side `ENCRYPTION_KEY` and signs for users. `demo/` scripts do **not** use custodial keys — they sign directly with fresh user-held ephemeral keys. Non-custodial wallet signing inside the Expo app (wallet connect / user-signed Soroban auth) is **not finished**. |
| **Horizon fallback (`txMode: "horizon-fallback"`)** | Real XLM payment on Stellar via Horizon, but a **plain payment op** — it does **not** call the Soroban contract, does **not** write a `TipRecord` on-chain, does **not** use handles, and does **not** pay protocol fees. Happens when Soroban is disabled (`LINKORA_SOROBAN_TIPS_DISABLED=true`), account/token simulation fails, or Soroban submission fails before inclusion and chain status is not `not_found`-uncertain. Explicitly labeled as `horizon-fallback` in DB, API response, and UI modal. |
| **Contract admin powers** | The admin address (`GBPONAGI…UEC`) can `set_fee_bps` (0–500 bps, hard-capped at 5%) and `upgrade` the contract Wasm in place. Handles and `TipRecord` entries written before an upgrade are in persistent storage, and a malicious admin upgrade could rewrite contract logic — inherent to admin-upgradeable Soroban contracts. |
| **Handles** | First-come-first-served on-chain strings with no DNS/domain verification, impersonation/dispute arbitration, or handle transfer/release mechanism (`AlreadyHasHandle` prevents changing a handle once set). |
| **Stellar Registry `unverified/` namespace** | Published without domain/DNS attestation (hence `unverified/` prefix). Wasm hash and `source_sha256` provenance **are** cryptographically verified by our scripts; namespace ownership is just the publisher Stellar account. |
| **Non-XLM tip tokens** | Supported by contract (`token: Address` parameter) and configurable via env vars. Default everywhere is native XLM via its SAC. Tips in non-native SEP-41 tokens require the tipper to hold that token and (for non-native assets) trustlines; automated demo scripts only run XLM flows by default. |

### Mocked, simulated, or off-chain ledger features (pre-existing — NOT part of hackathon tipping primitive)

These exist in the pre-existing app/backend and are **not** used by `tip` / `tip_handle` or the judge demo, but are disclosed explicitly so judges never confuse them with on-chain settlement:

| Feature | File(s) | What actually happens |
| --- | --- | --- |
| **"Private" / confidential chat tips (FHE)** | `linkora-socials-backend/apps/backend/src/services/encrypt.ts`, `.../src/modules/chats/chats.service.ts` (`sendTip` private path) | **Mock FHE.** The XLM transfer itself is a real custodial Horizon payment, but `encryptAmount` derives a deterministic pseudo-ciphertext identifier from a SHA-256 hash of a key — **no real FHE encryption** occurs, and plaintext `paymentAmount` is stored in MongoDB and pushed over Pusher to chat participants. Mobile `services/encrypt.ts` is an unimported client stub returning `mock_encrypt_*` strings. |
| **Ika dWallet (2PC-MPC non-custodial signing)** | `linkora-socials-backend/apps/backend/src/services/ika.ts`, `.../src/modules/wallet/wallet.service.ts` (`user.dWalletId` branch) | **Pre-alpha mock.** `ika.ts` derives a deterministic local Stellar keypair from seed material and signs via normal custodial `StellarService.sendTransaction` — no Ika network, no 2PC-MPC signing, no dWallet attestation. Mobile `services/ika.ts` is an unimported stub returning empty strings. Users without `dWalletId` use the normal custodial path. |
| **Post tokenization & `buyPostToken`** | `linkora-socials-backend/apps/backend/src/modules/posts/posts.service.ts` (`createPost` `isTokenized`, `buyPostToken`) | **Synthetic asset IDs, off-chain ownership ledger.** `tokenMintAddress` is a string `token_<postId>_<timestamp>`, **not** a real Stellar asset issuance or trustline. `buyPostToken` **does** transfer **real XLM** buyer→seller via custodial Horizon payment, but token supply/holders/prices are only MongoDB records — no on-chain token ownership exists. |
| **Mini-app games (dice, coinflip, spin) & airdrop** | `linkora-socials-backend/apps/backend/src/modules/mini-apps/mini-apps.service.ts` | **Simulated game economics on testnet.** Losing bets only log/record a loss in MongoDB (no XLM is deducted on-chain). Winning bets call `requestAirdrop` (Friendbot on testnet) instead of a funded house wallet. |
| **Mini-app token swap (`POST /mini-apps/swap`)** | `linkora-socials-backend/apps/backend/src/modules/mini-apps/mini-apps.service.ts`, `swap.service.ts` | **Simulated quote, DB-only history.** Quotes use price estimates with approximate/simulated `priceImpact` (not SDEX path-payment simulation), and `swapTokens` records the swap in MongoDB without executing an on-chain swap or token transfer. |
| **Mobile `services/encrypt.ts` & `services/ika.ts`** | `services/encrypt.ts`, `services/ika.ts` | Dead client stubs kept for API parity — **not imported anywhere** in `app/`, `components/`, `hooks/`, or `lib/`. |

### Tooling, testing & operational limitations (honest)

- **Root ESLint & Jest configs are missing**: root `package.json` has `lint`/`test`/`test:ci` scripts (`eslint . --ext .ts,.tsx`, `jest`), but the repo has **no root ESLint or Jest configuration file**. What **does** pass cleanly and runs in CI:
  - `tsc --noEmit` at root (0 TypeScript errors across mobile app + scripts)
  - `nest build` in `linkora-socials-backend/apps/backend` (0 TypeScript errors)
  - `cargo test --locked` in `contracts/linkora-social` (16/16 tests pass)
  - Live testnet verification scripts (`demo` and `verify` smoke run in CI where network is available — CI runs deterministic contract tests + type-checks + builds offline so CI never flakes on public RPC).
- **Translation scripts need `ts-node`**: `validate:translations` and `generate:translations` run `ts-node scripts/*.ts`, but `ts-node` is **not** listed in root `devDependencies` (run with `npx ts-node …` or `corepack pnpm dlx ts-node …`). Locale JSON files themselves are committed and loaded by `lib/i18n.ts`.
- **Full-stack UI/MongoDB integration not covered by automated tests**: the Expo UI and NestJS HTTP endpoints (with JWT auth, SMTP verification, MongoDB) were **type-checked / build-verified**, not exercised by an automated end-to-end browser/device test suite. Our automated live verification covers the Soroban contract, CLI flows, dashboard endpoints, and the compiled NestJS `StellarService` class directly. `apps/landing` (pre-existing Next.js landing page) is included as source and not part of hackathon scoring.
- **Public RPC / Friendbot reliability**: Stellar public testnet RPC, Horizon, and Friendbot occasionally rate-limit (HTTP 429) or drop connections. `demo/chain.mjs` retries transient errors with backoff and forces IPv4-first ordering; if Friendbot itself is rate-limiting your IP, wait ~30–60s and re-run `npm run demo`. Soroban `getEvents` scans bounded ledger windows (`~30,000` recent ledgers, paginated up to 40 pages), so very old events eventually fall outside the indexed window (individual tips remain permanently queryable via `get_tip(id)` in contract storage).
- **TTL & storage rent**: persistent contract entries extend TTL (~90 days) on writes/`get_tip` reads, but an entry never touched for that period can eventually be archived on-chain and need restoration. No automated keeper/cron currently bumps inactive handle or tip TTLs.
- **Security audits**: contract and backend have **not** received a formal third-party security audit. Do not deploy to mainnet or handle real funds without an audit and replacing custodial key storage with HSM/non-custodial signing.

---

## Repository Layout

```text
.
├── contracts/
│   ├── linkora-social/              # Soroban smart contract (Rust, soroban-sdk 22, 16 tests)
│   │   ├── src/lib.rs               # v2 tip / tip_handle / handle registry / receipts
│   │   ├── src/test.rs              # 16 unit tests
│   │   ├── Cargo.toml / Cargo.lock
│   │   └── test_snapshots/          # Soroban test snapshots (committed)
│   └── artifacts/
│       └── linkora-social-source.tar.gz  # Immutable published source (hash on-chain — do not modify)
├── scripts/
│   ├── build-contract.sh            # Deterministic build + hash assertion
│   └── verify-build.sh              # Clean extract → rebuild → compare with on-chain Wasm
├── demo/                            # Judge demo (pure Node ≥22.12, zero external UI deps)
│   ├── cli.mjs                      # npm run demo
│   ├── dashboard.mjs                # npm run dashboard (http://localhost:3737)
│   ├── verify.mjs                   # npm run verify
│   ├── verify-backend.mjs           # npm run verify:backend (NestJS StellarService on live testnet)
│   ├── chain.mjs / config.mjs
│   └── README.md
├── app/                             # Expo Router mobile screens (pre-existing UI + v2 tip wiring)
├── components/                      # React Native components (incl. feed/TipSuccessModal.tsx)
├── hooks/                           # TanStack Query hooks (incl. usePosts.ts)
├── lib/                             # api.ts, stellar.ts, i18n.ts
├── services/                        # stellar-social.ts (v2 tip proof) + legacy stubs (disclosed above)
├── locales/                         # 12 language JSON files
├── linkora-socials-backend/         # Separate pnpm monorepo (NestJS API + Next.js landing)
│   └── apps/backend/src/
│       ├── modules/stellar/stellar.service.ts   # v2 recordTipOnChain + getConfirmedSorobanTxStatus
│       └── modules/posts/posts.service.ts       # tipPost Soroban-first + safe Horizon fallback
├── docs/
│   ├── ABOUT.md / VISION.md         # Pre-existing product docs
│   └── archive/                     # Pre-hackathon status/planning docs (not specs of current code)
├── AGENTS.md                        # Contributor/agent architecture & tooling notes
├── LICENSE                          # MIT
└── package.json / tsconfig.json     # Root Expo app & demo convenience scripts
```

---

## CI

`.github/workflows/ci.yml` runs 4 jobs on push/PR to `main`:
- **Contract**: `cargo test --locked` in `contracts/linkora-social` (16 tests).
- **Mobile type-check**: `pnpm install --frozen-lockfile --ignore-scripts` then `tsc --noEmit` at repo root.
- **Backend build**: `pnpm install --frozen-lockfile --ignore-scripts` then `nest build` in `linkora-socials-backend`.
- **Demo package**: `npm ci --prefix demo` plus `node --check` on all 6 demo entrypoints.

The heavy Expo native prebuild, mobile E2E, and Rust→Wasm reproducible rebuild are kept out of required CI to keep runs fast and deterministic; judges can run all of them locally with the commands above.

## License

MIT License — see [`LICENSE`](LICENSE). All code in this repository (contract, demo scripts, backend, mobile app, and landing app) is open-sourced under MIT.
