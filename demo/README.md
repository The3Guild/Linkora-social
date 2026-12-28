# Linkora Social — Judge Demo (`demo/`)

Pure-Node (ESM) tools that exercise and verify the **live `linkora-social` Soroban contract on Stellar testnet**.
Nothing here is mocked: every tip moves real testnet XLM through the contract's atomic `token::Client` transfers and produces a Stellar Expert transaction you can inspect.

## Requirements

- **Node.js ≥ 22.12** (uses native `fetch`; tested on Node 22.23.5)
- Internet access to Stellar testnet RPC, Horizon, and Friendbot
- **Not required:** Rust, Stellar CLI, Docker, MongoDB, wallet extension/secret key, Expo, or a running backend server.

All keys used by the CLI and dashboard are **fresh, ephemeral keypairs generated in memory at runtime** and funded by Stellar Friendbot. No secret keys are read from disk, printed, or saved.

## Quickstart (from this directory)

```bash
cd demo
npm install        # or: npm ci   (package-lock.json is committed)
npm run demo       # end-to-end live CLI demo (~1–2 min)
```

Or from the repository root (after `npm run demo:setup` or `npm --prefix demo install`):

```bash
npm run demo
npm run demo:dashboard
npm run demo:verify
```

## Commands

| Command | Script | What it does |
| --- | --- | --- |
| `npm run demo` / `npm start` | `cli.mjs` | Full end-to-end testnet run (see steps below). Exits non-zero if **any** assertion fails. |
| `npm run dashboard` | `dashboard.mjs` | Starts an interactive local web dashboard on `http://localhost:3737` (`PORT` env to override). Zero external CDN requests. |
| `npm run verify` | `verify.mjs` | Provenance & live-state check: on-chain Wasm sha256, Stellar Registry `fetch_contract_id` / `fetch_hash`, `contractmetav0` metadata (`source_sha256`), repo archive sha256, live counters/tips/events. Automatically runs a clean-room byte-identical rebuild if Stellar CLI is on `PATH` or at `~/.local/bin/stellar` (skips rebuild gracefully otherwise). Force it (fail if missing) with `-- --rebuild` (requires Rust `1.98.1` + Stellar CLI `30.0.1`). |
| `npm run verify:backend` | `verify-backend.mjs` | Runs the **NestJS backend's own `StellarService.recordTipOnChain`** (loaded from compiled `dist/`) against live testnet. Requires backend build first: `cd ../linkora-socials-backend/apps/backend && pnpm install && pnpm build`. |

### What `npm run demo` checks

0. **Code & Registry identity**: fetches on-chain Wasm executable, verifies sha256 `fe76f71b…299e`, queries Stellar Registry contract `CDBL7MNO…Y4S` (`fetch_contract_id("linkora-social")`, `fetch_hash("linkora-social", "0.1.0")`), checks embedded `contractmetav0` `source_sha256` (`84fd900e…0362`) and local source archive sha256.
1. **Fresh identities**: generates creator and tipper keypairs in memory, funds both via Friendbot, verifies starting balances.
2. **Handle registration**: registers a unique `@orbit_xxxx` handle for the creator via `register_handle` and verifies `resolve_handle` + `handle_of`.
3. **Direct `tip` (12 XLM)**: creator/tipper sac balances checked on-chain — creator gains exactly `12 × (1 − 0.005) = 11.94 XLM` net, treasury receives `0.06 XLM`, tipper loses `12 XLM + network fee` (tipper is transaction source).
4. **`tip_handle` (8 XLM)**: tips `@orbit_xxxx` without pasting a `G…` address — verifies handle resolution, SAC balance deltas, `creator_earned`, `creator_tip_count`, `post_tip_total`, `post_tip_count`, `tip_count`, and `get_tip(id)` immutable `TipRecord` contents.
5. **Negative / safety tests**: `amount = 0` simulation rejected (`InvalidAmount` #4); self-tip simulation rejected (`SelfTip` #5); SAC balances confirmed unchanged after reverts.
6. **Events**: queries Soroban RPC `getEvents` for contract `tip` events and confirms our tips were emitted with expected topics/data.

### Dashboard (`npm run dashboard`)

- `GET /` — single-page HTML/JS UI (no external scripts/stylesheets). Shows contract ID, Registry links, live protocol config (`fee_bps`, treasury, `tip_count`), recent contract `tip` events from RPC, a handle lookup box, and a "Send testnet tip" form.
- `GET /api/state` — cached 6 seconds for fast UI polling; add `?fresh=1` to bypass cache.
- `GET /api/resolve?handle=...` — resolves a handle on-chain to its owner address.
- `POST /api/tip` with JSON `{ "handle": "linkora", "amount": 1.25, "postId": "optional", "message": "optional" }` (`amount` in XLM, `0.5`–`100`) — sends a real `tip_handle` transaction on Stellar testnet from an in-memory, Friendbot-funded ephemeral tipper keypair held only for the life of the server process. Returns `{ ok, tipId, txHash, ledger, amountXlm, recipientEarnedXlm, explorerUrl, ... }` (~8–15s per transaction).

### Configuration / environment overrides

All defaults point to the official v2 deployment; overrides are optional:

| Variable | Default |
| --- | --- |
| `LINKORA_SOCIAL_CONTRACT_ID` | `CBLY4CTFEXNRDZQRJ67WMCXEP36SVD73T6L6FGWYBXQ5HWX5POSPDTWU` |
| `LINKORA_TIP_TOKEN_CONTRACT` | Native XLM SAC on testnet `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC` (if set to a non-XLM token, CLI balance assertions still check that token's SAC balance — the tipper must hold that token) |
| `SOROBAN_RPC_URL` | `https://soroban-testnet.stellar.org` |
| `STELLAR_HORIZON_URL` | `https://horizon-testnet.stellar.org` |
| `STELLAR_FRIENDBOT_URL` | `https://friendbot.stellar.org` |
| `PORT` (dashboard) | `3737` |
| `BIND_HOST` (dashboard) | `127.0.0.1` (set `0.0.0.0` only if you want LAN access; anyone with access to the port can spend the ephemeral tipper's testnet XLM) |

### Network note (IPv6 / Happy Eyeballs)

On hosts with broken IPv6 routing or flaky Cloudflare TCP handshakes, Node's default Happy Eyeballs (`autoSelectFamily`) can abort IPv4 connections (`AggregateError: connect ETIMEDOUT …; connect ENETUNREACH …`) even when `curl` works. `chain.mjs` handles this automatically by disabling `net.setDefaultAutoSelectFamily(false)` and re-executing entrypoints once with `--dns-result-order=ipv4first` (guarded by `LINKORA_IPV4_REEXEC=1` so it never loops).

## Files

- `config.mjs` — public contract addresses, hashes, URLs, stroops↔XLM conversion helpers
- `chain.mjs` — Soroban RPC / Horizon / Friendbot helpers, read simulations, retries, `contractmetav0` parser, Registry verification, `getEvents` pagination
- `cli.mjs` — automated end-to-end assertion suite
- `dashboard.mjs` — local HTTP server + inline UI for interactive tipping and live inspection
- `verify.mjs` — provenance / Registry / source-rebuild verifier
- `verify-backend.mjs` — live testnet verification of the NestJS `StellarService.recordTipOnChain` code path

## License

MIT — see `../LICENSE`.
