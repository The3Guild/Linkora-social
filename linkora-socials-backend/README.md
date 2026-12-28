# Linkora Social — Backend & Landing Workspace

This directory is the **backend and landing-page workspace inside the unified [`The3Guild/Linkora-social`](https://github.com/The3Guild/Linkora-social) repository**. For the hackathon overview, live on-chain contract addresses, and the one-command judge demo, start at the **[root README](../README.md)**.

This workspace is licensed under the [MIT License](LICENSE). It is a standalone pnpm workspace with its own `pnpm-workspace.yaml` and `pnpm-lock.yaml` (not part of the root Expo `pnpm install`).

## Repository layout (inside `linkora-socials-backend/`)

```text
linkora-socials-backend/
├── apps/
│   ├── backend/          # NestJS 11 API + MongoDB (Mongoose) + Stellar (Horizon + Soroban)
│   └── landing/          # Next.js 14 landing page (pre-existing, not part of Full Orbit scope)
├── pnpm-workspace.yaml
├── pnpm-lock.yaml
└── package.json          # packageManager: pnpm@8.15.0
```

The Expo/React Native mobile app lives at the **repository root** (`../app`, `../components`, etc.) — not in a separate repository.

## Apps

### Backend API (`apps/backend`)

- **Stack**: NestJS, MongoDB/Mongoose, `@stellar/stellar-sdk` 13.3.0 (Horizon + Soroban RPC).
- **Full Orbit addition**: atomic Soroban tipping via `StellarService.recordTipOnChain()` calling the deployed `linkora-social` v2 contract (`CBLY4CTFEXNRDZQRJ67WMCXEP36SVD73T6L6FGWYBXQ5HWX5POSPDTWU` on Stellar testnet), with Soroban-first `PostsService.tipPost` orchestration, explicit `txMode` (`soroban` vs `horizon-fallback`), and double-payment protections. Details in [root README](../README.md#app--backend-integration-v2-soroban-flow).
- **Global prefix**: `/api` · **Default port**: `3000` · **Health check**: `GET /api/health`.
- **Custody note**: user Stellar secret keys are held server-side encrypted with AES-256-CBC (`ENCRYPTION_KEY`) — custodial model. Read the root README's [limitations section](../README.md#explicit-disclosures-not-finished-mocked-simulated-or-known-limitations) before running in any shared environment.

### Landing Page (`apps/landing`)

- **Stack**: Next.js 14, TypeScript, Tailwind CSS, Framer Motion.
- Pre-existing product showcase / waitlist page; not part of hackathon scoring.

## Getting started (Backend)

Prerequisites: **Node.js ≥ 22** (`corepack` available), **pnpm 8.15.0** (resolved automatically via `corepack pnpm`), and **MongoDB** (local `mongod` or Atlas).

From **this directory** (`linkora-socials-backend/`):

```bash
# 1. Install workspace dependencies (uses pnpm 8.15.0 from packageManager)
corepack pnpm install

# 2. Configure backend environment
cd apps/backend
cp .env.example .env
# Edit .env: set MONGODB_URI, a strong random JWT_SECRET, and a random 32-byte hex
# ENCRYPTION_KEY (replace the all-zero placeholder), plus Brevo or Gmail SMTP creds
# for signup verification emails.

# 3. Run in development (API at http://localhost:3000/api)
corepack pnpm start:dev

# 4. Or build & run production bundle (nest build outputs to dist/src/...)
corepack pnpm build
corepack pnpm start:prod
```

> **IPv6 / Happy Eyeballs tip**: on hosts with broken IPv6 routing or flaky TLS handshakes, start Node with `NODE_OPTIONS=--dns-result-order=ipv4first corepack pnpm start:dev`.

From `linkora-socials-backend/` root, shortcuts also work: `corepack pnpm backend` and `corepack pnpm landing` (after installing dependencies with `corepack pnpm install`).

## Verifying the backend's Soroban path on live testnet (no MongoDB needed)

After `corepack pnpm build` in `apps/backend`, run from the repo root:

```bash
npm --prefix demo install
npm run demo:verify:backend
```

This instantiates the compiled `StellarService` directly in Node, generates an ephemeral wallet in memory (AES-256-CBC encrypted in RAM with a random throwaway key), funds it with Friendbot, and executes a real 2.5 XLM atomic `tip` on Stellar testnet — verifying on-chain balances, `creator_earned`, and the `TipRecord` stored in the contract.

## Documentation

- **Main project README (contract, demo, provenance, scope, limitations)**: [`../README.md`](../README.md)
- **Judge demo reference**: [`../demo/README.md`](../demo/README.md)
- **Backend env template**: [`apps/backend/.env.example`](apps/backend/.env.example)
- **Landing env template**: [`apps/landing/.env.local.example`](apps/landing/.env.local.example)
- **Deployment blueprint (Render)**: [`../render.yaml`](../render.yaml) (includes `LINKORA_SOCIAL_CONTRACT_ID` and `SOROBAN_RPC_URL`; secrets use `sync: false`)

## Contributing & License

We welcome contributions under MIT — see [CONTRIBUTING.md](CONTRIBUTING.md). This project is open-source software licensed under the [MIT License](LICENSE).
