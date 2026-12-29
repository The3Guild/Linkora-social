# DoraHacks BUIDL Submission — Copy & Judge Checklist

**Hackathon:** Stellar Hacks: Full Orbit · **Deadline:** 2026-12-29 20:00 UTC
**Status:** Submission-ready. This document contains ready-to-paste copy and verifiable on-chain evidence. It does **not** claim an award or placement that has not been announced.

---

## Ready-to-paste submission

### Project name
**Linkora Social — Atomic Soroban Tipping & Creator Handles**

### One-line tagline
Tip creators by `@handle` or `G…` address in one atomic Soroban transaction on Stellar testnet — with source-to-Wasm provenance anyone can verify.

### Track / category
Stellar · Soroban · SocialFi / Creator Payments (Full Orbit)

### Description (paste into BUIDL form)
> Linkora Social adds a portable, on-chain social tipping and creator-handle primitive to Stellar, paired with a working NestJS API, Expo/React Native app integration, a one-command live judge demo, and a Stellar Registry publication.
>
> Fans tip by human-readable `@handle` (`tip_handle`) or `G…` address (`tip`) in XLM via its Stellar Asset Contract, or any SEP-41 token. Inside a **single Soroban invocation**, the contract transfers `net` to the creator, routes a bounded protocol fee (deployed 0.5%, hard-capped at 5% in code) to the treasury, writes an immutable `TipRecord`, updates per-post and per-creator counters, and emits a `tip` event. Either everything commits or nothing moves — no "DB says tipped, chain never paid" window.
>
> Handles are first-come-first-served on-chain strings (`^[a-z][a-z0-9_]{2,19}$`), with one handle per address and in-contract resolution, so tippers never paste a 56-character address or trust an off-chain lookup.
>
> **Verifiable right now on Stellar testnet:**
> - Contract `CBLY4CTFEXNRDZQRJ67WMCXEP36SVD73T6L6FGWYBXQ5HWX5POSPDTWU` ([Stellar Expert](https://stellar.expert/explorer/testnet/contract/CBLY4CTFEXNRDZQRJ67WMCXEP36SVD73T6L6FGWYBXQ5HWX5POSPDTWU))
> - Stellar Registry `unverified/linkora-social` Wasm `0.1.0` ([contract](https://testnet.rgstry.xyz/contracts/unverified/linkora-social), [Wasm](https://testnet.rgstry.xyz/wasms/unverified/linkora-social/v/0.1.0))
> - Wasm sha256 `fe76f71bd20a254649bfe20117bc951ded69d8ff435e8f6158117ec5ddf4299e` (12,345 bytes); embedded `contractmetav0` `source_sha256` `84fd900e768f6ee2e49c10d4756e3df82d8dca562f922dffa619ab34b4540362` matches the committed source archive, and a clean-room rebuild is **byte-identical** to the deployed Wasm.
> - One-command judge demo: `git clone https://github.com/The3Guild/Linkora-social.git && cd Linkora-social/demo && npm install && npm run demo` (Node ≥22.12 only; fresh Friendbot-funded ephemeral keys; real testnet transactions asserted end to end).
> - Interactive dashboard: `npm run demo:dashboard` → http://localhost:3737 (send a real testnet tip to `@linkora` from a browser with no wallet extension).
> - Full provenance check: `npm run demo:verify` (and `npm run demo:verify -- --rebuild`).
>
> **Honest scope & disclosures:** Only work completed Dec 14–29, 2026 is claimed for judging (Soroban v2 contract, testnet deployment/Registry publication, reproducible-build provenance, `demo/` suite, backend v2 Soroban settlement + double-payment protection, mobile v2 tip receipt UI, MIT open-source packaging, CI). Pre-existing feed/chat/auth/mini-app code is included for context and **not** claimed. Testnet only; the Expo app signs via custodial backend-encrypted keys (the demo signs with ephemeral user-held keys); Horizon fallback is a real XLM payment but not a contract receipt; pre-existing FHE/Ika/post-token/game/swap features are mocked or simulated as disclosed in the README. No formal security audit.

### Links
- **GitHub (MIT, public):** https://github.com/The3Guild/Linkora-social
- **One-command demo / judge quickstart:** https://github.com/The3Guild/Linkora-social#-judge-quickstart--one-command-live-testnet
- **Live contract (Stellar Expert):** https://stellar.expert/explorer/testnet/contract/CBLY4CTFEXNRDZQRJ67WMCXEP36SVD73T6L6FGWYBXQ5HWX5POSPDTWU
- **Stellar Registry (contract / Wasm):** https://testnet.rgstry.xyz/contracts/unverified/linkora-social · https://testnet.rgstry.xyz/wasms/unverified/linkora-social/v/0.1.0
- **CI:** https://github.com/The3Guild/Linkora-social/actions/workflows/ci.yml

---

## Rubric alignment (judge quick map)

| Criterion | Weight | Where to look |
| --- | --- | --- |
| **Working product** | 30 | `npm run demo` (real testnet tips, handles, negative revert tests, events), `npm run demo:dashboard` (interactive tip form), `npm run demo:verify:backend` (compiled NestJS `StellarService` on live testnet), preserved Expo tipping UI. |
| **Innovation** | 25 | Atomic in-contract SAC/fee split + immutable receipts, on-chain `@handle` registry with one-handle-per-address, fee capped in code at 5%, SEP-46/SEP-58 `contractmetav0` `source_sha256` + byte-identical clean-room rebuild instead of Docker verifier dependency. |
| **Market fit** | 25 | Solves a concrete social-app problem: memorable creator handles, no 56-char address/memo errors, no backend "promised later" payouts, composable `creator_earned` / `post_tip_total` read views for real apps. Existing Expo frontend keeps its tipping features intact. |
| **Code quality** | 20 | 16 Soroban Rust unit tests, `tsc --noEmit` 0 errors, `nest build` 0 errors, 4 green GitHub Actions CI jobs, typed API contract (`txMode`, `contractTxHash`), double-payment guard with raw JSON-RPC confirmation, explicit scope/disclosure docs. |

---

## 10-minute judge walkthrough

1. **Clone & run one command** (~1–2 min): `cd demo && npm install && npm run demo`. All checks must print `✓`; the script exits non-zero on any failed assertion.
2. **Inspect a real transaction** from the CLI output on Stellar Expert: `invoke_host_function` → `tip` / `tip_handle`, two inner `transfer` ops (net to creator, 0.5% to treasury), `tip` contract event, and `get_tip(id)` receipt.
3. **Interactive proof**: `npm run demo:dashboard`, open http://localhost:3737, send a testnet tip to `@linkora`, confirm the new `txHash` on Stellar Expert and the green "Verified: on-chain Wasm == Registry & source hash" badge.
4. **Provenance**: `npm run demo:verify` (pure Node; auto-runs clean-room rebuild if Stellar CLI is installed) or `bash scripts/verify-build.sh` → `SUCCESS: Rebuilt Wasm is byte-identical to on-chain Wasm`.
5. **App code path**: `npm run demo:verify:backend` against compiled `apps/backend/dist/src/modules/stellar/stellar.service.js` (see root README for the 5-line build prerequisite).
6. **Read scope & disclosures**: root `README.md` → "Hackathon Scope" and "Explicit Disclosures".

---

## Pre-submit checklist (for the submitter)

- [ ] Paste the description above into the DoraHacks BUIDL form and add the GitHub + contract links.
- [ ] Optionally attach a screenshot of `npm run demo` passing and/or the dashboard at http://localhost:3737.
- [ ] Submit before **2026-12-29 20:00 UTC**.
- [ ] After an official result is announced, add the verified award/result link to `README.md` and this file — do **not** claim a win before it is confirmed.

---

## 2026 "Mixtape" features added (Dec 28, 2026)

Two additional 2026 Stellar features were integrated during the final day of the hackathon window:

### 1. x402 Agent Payments — `GET /api/creators/:address/stats`

The backend now exposes a pay-per-use creator data API protected by the x402 HTTP payment protocol (live on Stellar mainnet since 2026).

- **What it does:** An AI agent (or any HTTP client) hits `GET /api/creators/:address/stats` and receives an HTTP 402 challenge describing the required Soroban SAC micropayment (default 0.001 XLM). The agent signs a SAC `transfer()` Soroban auth entry and retries with an `X-Payment-Signature` header. The backend verifies via the x402 facilitator and returns live on-chain stats (`creator_earned`, `creator_tip_count`, `handle_of`) read directly from the Linkora Social contract.
- **Code:** `linkora-socials-backend/apps/backend/src/modules/creators/` (service, controller, middleware, module)
- **Demo:** `npm run demo:agent` (requires backend running on `:3000`) — walks through all 6 steps: discovery → 402 probe → Friendbot fund → auth entry build → payment retry → stats display.
- **Status:** Demo mode (`X402_DEMO_MODE=true` default) issues real 402 challenges and builds real Soroban auth entries; the facilitator settlement step is skipped for the judge demo. Set `X402_DEMO_MODE=false` and configure `X402_FACILITATOR_URL` for production on-chain settlement.
- **References:** https://developers.stellar.org/docs/build/agentic-payments/x402

### 2. Smart Account Kit — Passkey signing integration

The Expo mobile app now has an integration layer (`services/passkey-signing.ts`) for non-custodial tip signing using Stellar's Smart Account Kit (OpenZeppelin Smart Account contracts + WebAuthn passkeys, shipped as a 2026 Stellar tooling addition).

- **What it does:** `PasskeySigningService.tipWithPasskey()` replaces the custodial `api.tipPost()` path: it uses `SmartAccountClient.connectWallet()` to trigger a Face ID / Touch ID challenge, signs the Soroban `tip()` auth entry directly on-device, and submits via the OpenZeppelin Relayer (handles fee sponsorship). No secret key leaves the device.
- **Code:** `services/passkey-signing.ts`
- **Status:** `EXPO_PUBLIC_PASSKEY_ENABLED=false` by default. The service dynamically imports `@stellar/smart-account-kit` and falls back gracefully to the custodial path if the SDK or native WebAuthn module is unavailable — the app functions identically in fallback mode. Fully enabling requires a React Native WebAuthn native module (`expo-passkeys` or `react-native-passkeys`) and an OpenZeppelin Relayer API key (free testnet key at https://channels.openzeppelin.com/testnet/gen).
- **Why no native WebAuthn in Expo Go:** Expo Go does not support native modules. A development build (`expo prebuild && expo run:android`) with a WebAuthn native module is the prerequisite. The architecture (Smart Account Kit SDK + Relayer + OpenZeppelin Smart Account contract) is production-ready; only the native bridge is pending.
- **References:** https://github.com/stellar/smart-account-kit · https://developers.stellar.org/docs/build/guides/contract-accounts/smart-wallets

### Updated demo commands

| Command | What it shows |
| --- | --- |
| `npm run demo:agent` | AI agent pays x402 micropayment (Soroban SAC auth entry) to query creator stats |
| `npm run demo` | Core Soroban tip / tip_handle / handle demo (unchanged) |
| `npm run demo:dashboard` | Interactive dashboard with live contract state (unchanged) |
| `npm run demo:verify` | Provenance check: on-chain Wasm hash + Registry + source_sha256 (unchanged) |
