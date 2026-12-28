# Linkora Social Backend API (`apps/backend`)

NestJS 11 + MongoDB (Mongoose) API for Linkora Social, with **atomic Soroban tipping and creator-handle integration** on Stellar.

License: **MIT** (see repository root `LICENSE`).

## Full Orbit (Stellar Hacks) — what to look at

| File | Role |
| --- | --- |
| `src/modules/stellar/stellar.service.ts` | `recordTipOnChain()` builds, simulates, signs, and submits the v2 contract `tip(from, to, token, post_id, amount, message)` call; `getConfirmedSorobanTxStatus()` confirms outcomes via raw JSON-RPC `getTransaction` + Horizon (avoids SDK 13 `TransactionMeta` XDR parse failure on modern ledgers); `getTipTokenContractId()` defaults to native XLM SAC. |
| `src/modules/posts/posts.service.ts` | `tipPost()` runs **Soroban first**; on success skips Horizon payment (`txMode = 'soroban'`, `signature = contractTxHash`), with double-payment protection on ambiguous errors and explicit `horizon-fallback` only when safe/disabled. |
| `src/schemas/tip.schema.ts` | Persists `signature`, `txMode`, `contractTxHash`, `message`, participants, and post reference. |
| `src/modules/stellar/stellar.controller.ts` | Wallet/stellar endpoints (balance, history, etc.). |
| `src/modules/posts/posts.controller.ts` | `POST /api/posts/:id/tip` (JWT-guarded), `GET /api/posts/:id/tips`. |

- Default v2 contract (Stellar testnet): `CBLY4CTFEXNRDZQRJ67WMCXEP36SVD73T6L6FGWYBXQ5HWX5POSPDTWU`
- Stellar Expert: https://stellar.expert/explorer/testnet/contract/CBLY4CTFEXNRDZQRJ67WMCXEP36SVD73T6L6FGWYBXQ5HWX5POSPDTWU

## Setup & run

Requires Node ≥ 22, pnpm (`corepack pnpm` resolves 8.15.0 from workspace `packageManager`), and MongoDB.

```bash
# From linkora-socials-backend/ (monorepo root):
corepack pnpm install

# From linkora-socials-backend/apps/backend/ (this directory):
cp .env.example .env
# Set MONGODB_URI, a random JWT_SECRET, a random 32-byte hex ENCRYPTION_KEY, and SMTP creds.
# ENCRYPTION_KEY must NOT remain all zeros outside throwaway local tests.

corepack pnpm start:dev      # watch mode on 0.0.0.0:3000 (global prefix /api)
corepack pnpm build          # nest build → dist/src/...
corepack pnpm start:prod     # node dist/src/main
corepack pnpm test           # jest unit tests (pre-existing specs)
```

On hosts with broken IPv6 routes, prefix `NODE_OPTIONS=--dns-result-order=ipv4first`.

## Verify `StellarService` live on testnet (no MongoDB/SMTP needed)

After `corepack pnpm build`, run from the repository root:

```bash
npm --prefix demo install
npm run demo:verify:backend
```

## Environment variables

See `.env.example` and the [root README env table](../../../README.md#environment-variable-reference-no-secrets-committed) for the complete list, including `LINKORA_SOCIAL_CONTRACT_ID`, `SOROBAN_RPC_URL`, `LINKORA_TIP_TOKEN_CONTRACT`, and `LINKORA_SOROBAN_TIPS_DISABLED`.

## Known limitations (summary)

- Custodial model: user Stellar secret keys are stored server-side encrypted with AES-256-CBC (`ENCRYPTION_KEY`). Suitable for testnet demo, not audited for mainnet custody.
- Email verification requires working Brevo (`BREVO_API_KEY`) or Gmail SMTP (`GMAIL_USER` + `GMAIL_APP_PASSWORD`) credentials.
- Pre-existing mock modules exist outside post tipping: `src/services/encrypt.ts` (mock FHE for private chat tips — XLM moves via real Horizon payment, amount encryption is simulated), `src/services/ika.ts` (mock dWallet — local key derivation + custodial signing), synthetic post-token IDs, and mini-app game/swap simulations. Full details in the [root README disclosures](../../../README.md#explicit-disclosures-not-finished-mocked-simulated-or-known-limitations).
