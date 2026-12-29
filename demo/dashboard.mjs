#!/usr/bin/env node
/**
 * Interactive local web dashboard for the Linkora Social Soroban contract.
 *
 * - Runs on http://localhost:3737 (override with PORT env var). Binds to 127.0.0.1 by default.
 * - Pure Node http server + inline HTML/CSS/JS — no build step, no external CDN calls.
 * - Displays live on-chain stats, Stellar Registry / Wasm-hash / source_sha256 verification,
 *   handle resolution, and the latest `tip` / `handle` contract events from Soroban RPC.
 * - Lets judges send a REAL testnet XLM tip from an ephemeral, Friendbot-funded browser-session
 *   tipper (key generated in memory on this machine, never persisted or sent anywhere).
 *
 * Usage:
 *   npm run dashboard
 *   open http://localhost:3737
 */
import http from 'node:http';
import * as StellarSdk from '@stellar/stellar-sdk';
import {
  ensureIpv4First,
  createServer,
  verifyOnChainCode,
  readContract,
  invokeContract,
  fundWithFriendbot,
  getSacBalance,
  getRecentTipEvents,
  addressToScVal,
  nativeToScValString,
  i128ToScVal,
  xlmToStroops,
} from './chain.mjs';
import {
  CONTRACT_ID,
  NATIVE_XLM_SAC,
  REGISTRY_WASM_NAME,
  REGISTRY_VERSION,
  EXPECTED_WASM_HASH,
  EXPECTED_SOURCE_SHA256,
  REFERENCE_HANDLE,
  REFERENCE_DEMO_POST_ID,
  STROOPS_PER_XLM,
  contractExplorerUrl,
  accountExplorerUrl,
  txExplorerUrl,
  REGISTRY_EXPLORER_CONTRACT_URL,
  REGISTRY_EXPLORER_WASM_URL,
  GITHUB_REPO_URL,
  stroopsToXlm,
} from './config.mjs';

ensureIpv4First();

const PORT = Number(process.env.PORT || 3737);
const BIND_HOST = process.env.BIND_HOST || '127.0.0.1';
const server = createServer();

// Ephemeral, in-memory-only demo tipper keypair (funded with Friendbot on first use).
const demoTipper = StellarSdk.Keypair.random();
let demoTipperFunded = false;
let demoTipperPromise = null;

async function ensureDemoTipper() {
  if (!demoTipperPromise) {
    demoTipperPromise = (async () => {
      const fundHash = await fundWithFriendbot(demoTipper.publicKey());
      demoTipperFunded = true;
      return fundHash;
    })().catch((err) => {
      demoTipperPromise = null;
      throw err;
    });
  }
  return demoTipperPromise;
}

// Warm up the ephemeral tipper in the background so the first click is fast.
ensureDemoTipper().catch(() => {});

let cachedState = { data: null, at: 0 };
let inflightState = null;

async function getDashboardState(force = false) {
  if (!force && cachedState.data && Date.now() - cachedState.at < 6000) {
    return cachedState.data;
  }
  if (inflightState) return inflightState;
  inflightState = (async () => {
    try {
      const ownerAddr = await safeResolveLinkora();
      const [
        codeVer,
        tipCount,
        cfg,
        creatorTipCount,
        postTotal,
        postCount,
        eventsInfo,
      ] = await Promise.all([
        verifyOnChainCode(server),
        readContract(server, 'tip_count'),
        readContract(server, 'get_config'),
        readContract(server, 'creator_tip_count', [addressToScVal(ownerAddr)]).catch(() => 0),
        readContract(server, 'post_tip_total', [
          nativeToScValString(REFERENCE_DEMO_POST_ID),
          addressToScVal(NATIVE_XLM_SAC),
        ]),
        readContract(server, 'post_tip_count', [nativeToScValString(REFERENCE_DEMO_POST_ID)]),
        getRecentTipEvents(server, 12),
      ]);

      let linkoraEarned = 0n;
      try {
        linkoraEarned = BigInt(
          await readContract(server, 'creator_earned', [
            addressToScVal(ownerAddr),
            addressToScVal(NATIVE_XLM_SAC),
          ]),
        );
      } catch {}

      let tipperBal = 0n;
      try {
        tipperBal = await getSacBalance(server, demoTipper.publicKey());
      } catch {}

      const data = {
        network: 'Stellar Testnet',
        contractId: CONTRACT_ID,
        nativeTokenSac: NATIVE_XLM_SAC,
        registryName: `${REGISTRY_WASM_NAME}@${REGISTRY_VERSION}`,
        verification: {
          fullyVerified: codeVer.fullyVerified,
          onChainWasmSha256: codeVer.onChainWasmSha256,
          expectedWasmSha256: EXPECTED_WASM_HASH,
          contractMeta: codeVer.contractMeta,
          expectedSourceSha256: EXPECTED_SOURCE_SHA256,
          embeddedSourceShaMatches: codeVer.embeddedSourceShaMatches,
          registryNameMatches: codeVer.registryNameMatches,
          registryWasmMatches: codeVer.registryWasmMatches,
          registryResolvedContractId: codeVer.registryResolvedContractId,
        },
        links: {
          contract: contractExplorerUrl(),
          registryContract: REGISTRY_EXPLORER_CONTRACT_URL,
          registryWasm: REGISTRY_EXPLORER_WASM_URL,
          creatorAccount: accountExplorerUrl(ownerAddr),
          tipperAccount: accountExplorerUrl(demoTipper.publicKey()),
          github: GITHUB_REPO_URL,
        },
        stats: {
          tipCount: String(tipCount),
          feeBps: Number(cfg.fee_bps),
          treasury: cfg.treasury,
          admin: cfg.admin,
          linkoraHandle: REFERENCE_HANDLE,
          linkoraOwner: ownerAddr,
          linkoraEarnedXlm: stroopsToXlm(linkoraEarned),
          linkoraTipCount: Number(creatorTipCount) || null,
          referencePostId: REFERENCE_DEMO_POST_ID,
          referencePostTotalXlm: stroopsToXlm(postTotal),
          referencePostTipCount: Number(postCount),
          latestLedger: eventsInfo.latestLedger,
        },
        tipper: {
          address: demoTipper.publicKey(),
          funded: demoTipperFunded,
          balanceXlm: stroopsToXlm(tipperBal),
        },
        events: eventsInfo.events.map((e) => ({
          ...e,
          amountXlm: e.amount !== undefined ? stroopsToXlm(e.amount) : undefined,
          netXlm: e.net !== undefined ? stroopsToXlm(e.net) : undefined,
          explorerUrl: txExplorerUrl(e.txHash),
        })),
      };
      cachedState = { data, at: Date.now() };
      return data;
    } finally {
      inflightState = null;
    }
  })();
  return inflightState;
}

async function safeResolveLinkora() {
  try {
    const v = await readContract(server, 'resolve_handle', [nativeToScValString(REFERENCE_HANDLE)]);
    return v || 'GAGJPEUZAF52HMG2ZND2FN44UCZ3BG7HXYJJW6PWEG3DXJG2O4VEY6UA';
  } catch {
    return 'GAGJPEUZAF52HMG2ZND2FN44UCZ3BG7HXYJJW6PWEG3DXJG2O4VEY6UA';
  }
}
async function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 16_384) {
        reject(new Error('Request body too large'));
        req.destroy();
      }
    });
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

async function handleApi(req, res, url) {
  if (req.method === 'GET' && url.pathname === '/api/state') {
    const data = await getDashboardState(url.searchParams.get('fresh') === '1');
    return sendJson(res, 200, data);
  }

  if (req.method === 'GET' && url.pathname === '/api/resolve') {
    const handle = String(url.searchParams.get('handle') || '').trim().replace(/^@/, '');
    if (!/^[a-z][a-z0-9_]{2,19}$/.test(handle)) {
      return sendJson(res, 400, {
        ok: false,
        error: 'Handle must be 3–20 chars: start with a-z, then lowercase letters, digits, or _',
      });
    }
    const owner = await readContract(server, 'resolve_handle', [nativeToScValString(handle)]);
    return sendJson(res, 200, {
      ok: true,
      handle,
      owner,
      explorerUrl: owner ? accountExplorerUrl(owner) : null,
    });
  }

  if (req.method === 'POST' && url.pathname === '/api/tip') {
    const body = await readBody(req);
    const amountXlm = Number(body.amount);
    const message = String(body.message || 'gm from Linkora Full Orbit dashboard!').slice(0, 200);
    const handle = String(body.handle || REFERENCE_HANDLE).trim().replace(/^@/, '');
    const postId = String(body.postId || REFERENCE_DEMO_POST_ID).slice(0, 128) || REFERENCE_DEMO_POST_ID;

    if (!Number.isFinite(amountXlm) || amountXlm < 0.5 || amountXlm > 100) {
      return sendJson(res, 400, { ok: false, error: 'Amount must be between 0.5 and 100 XLM' });
    }
    if (!/^[a-z][a-z0-9_]{2,19}$/.test(handle)) {
      return sendJson(res, 400, { ok: false, error: 'Invalid recipient handle format' });
    }

    await ensureDemoTipper();
    const tipperAddr = demoTipper.publicKey();

    const owner = await readContract(server, 'resolve_handle', [nativeToScValString(handle)]);
    if (!owner) {
      return sendJson(res, 400, { ok: false, error: `Handle "${handle}" is not registered on-chain` });
    }
    if (owner === tipperAddr) {
      return sendJson(res, 400, { ok: false, error: 'Cannot tip yourself' });
    }

    const stroops = xlmToStroops(amountXlm);
    // Tip by handle (or direct if same — tip_handle exercises the handle registry end-to-end).
    const result = await invokeContract(server, demoTipper, 'tip_handle', [
      addressToScVal(tipperAddr),
      nativeToScValString(handle),
      addressToScVal(NATIVE_XLM_SAC),
      nativeToScValString(postId),
      i128ToScVal(stroops),
      nativeToScValString(message),
    ]);

    // Invalidate cached state so the next refresh immediately reflects the new tip.
    cachedState.at = 0;

    const recipientEarned = await readContract(server, 'creator_earned', [
      addressToScVal(owner),
      addressToScVal(NATIVE_XLM_SAC),
    ]);

    return sendJson(res, 200, {
      ok: true,
      tipId: result.returnJson,
      txHash: result.hash,
      ledger: result.ledger,
      recipientHandle: handle,
      recipientOwner: owner,
      amountXlm: stroopsToXlm(stroops),
      recipientEarnedXlm: stroopsToXlm(recipientEarned),
      explorerUrl: txExplorerUrl(result.hash),
      tipperAccountUrl: accountExplorerUrl(tipperAddr),
    });
  }

  return sendJson(res, 404, { error: 'Not found' });
}

const HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Linkora Social · Full Orbit On-Chain Demo</title>
<style>
  :root {
    --bg: #0a0f1e; --panel: #111a30; --panel2: #0d1528; --border: #1f2d4d;
    --text: #eef3ff; --muted: #94a3c4; --accent: #fdcb52; --blue: #4f9cf9;
    --green: #22c55e; --green-bg: rgba(34,197,94,0.12); --red: #ef4444;
  }
  * { box-sizing: border-box; }
  body { margin: 0; background: radial-gradient(1200px 600px at 80% -10%, #16264a 0%, var(--bg) 60%); color: var(--text); font-family: ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, sans-serif; min-height: 100vh; }
  a { color: var(--blue); text-decoration: none; } a:hover { text-decoration: underline; }
  .wrap { max-width: 1100px; margin: 0 auto; padding: 32px 20px 64px; }
  header { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: flex-start; gap: 16px; margin-bottom: 24px; }
  h1 { margin: 0 0 6px; font-size: 28px; letter-spacing: -0.5px; }
  .sub { color: var(--muted); font-size: 14px; margin: 0; }
  .badge { display: inline-flex; align-items: center; gap: 8px; padding: 8px 14px; border-radius: 999px; font-weight: 600; font-size: 13px; border: 1px solid var(--border); }
  .badge.ok { background: var(--green-bg); color: #4ade80; border-color: rgba(74,222,128,0.3); }
  .badge.bad { background: rgba(239,68,68,0.12); color: #f87171; }
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 14px; margin-bottom: 20px; }
  .card { background: var(--panel); border: 1px solid var(--border); border-radius: 16px; padding: 18px; }
  .kpi-label { font-size: 12px; color: var(--muted); text-transform: uppercase; letter-spacing: 0.06em; }
  .kpi-val { font-size: 26px; font-weight: 700; margin-top: 6px; font-variant-numeric: tabular-nums; }
  .kpi-sub { font-size: 12px; color: var(--muted); margin-top: 6px; }
  .two { display: grid; grid-template-columns: 1fr 1fr; gap: 18px; margin-bottom: 20px; }
  @media (max-width: 820px) { .two { grid-template-columns: 1fr; } }
  h2 { font-size: 17px; margin: 0 0 14px; }
  label { display: block; font-size: 12px; color: var(--muted); margin: 10px 0 5px; }
  input { width: 100%; background: var(--panel2); color: var(--text); border: 1px solid var(--border); border-radius: 10px; padding: 10px 12px; font-size: 14px; }
  button { cursor: pointer; border: 0; border-radius: 10px; padding: 11px 16px; font-weight: 600; font-size: 14px; background: var(--accent); color: #141b2d; margin-top: 14px; transition: opacity .15s; }
  button:hover { opacity: 0.9; } button:disabled { opacity: 0.55; cursor: wait; }
  button.ghost { background: var(--panel2); color: var(--text); border: 1px solid var(--border); }
  .row { display: flex; gap: 10px; align-items: center; } .row > input { flex: 1; } .row > button { margin-top: 0; white-space: nowrap; }
  .mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; word-break: break-all; }
  .muted { color: var(--muted); } .small { font-size: 12px; }
  .kv { padding: 8px 0; border-bottom: 1px solid rgba(31,45,77,0.6); font-size: 13px; }
  .kv:last-child { border-bottom: 0; }
  .pill { display: inline-block; font-size: 11px; padding: 2px 8px; border-radius: 999px; background: rgba(79,156,249,0.15); color: #7db8ff; margin-right: 6px; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  th { text-align: left; color: var(--muted); font-weight: 500; font-size: 11px; text-transform: uppercase; letter-spacing: .05em; padding: 8px; border-bottom: 1px solid var(--border); }
  td { padding: 10px 8px; border-bottom: 1px solid rgba(31,45,77,0.45); vertical-align: top; }
  .status { font-size: 13px; margin-top: 12px; min-height: 20px; }
  .status.err { color: #f87171; } .status.ok { color: #4ade80; }
  .links { display: flex; flex-wrap: wrap; gap: 14px; font-size: 13px; margin-top: 8px; }
  .feed-scroll { overflow-x: auto; }
</style>
</head>
<body>
<div class="wrap">
  <header>
    <div>
      <h1>Linkora Social — Soroban Tipping Primitive</h1>
      <p class="sub">Stellar Hacks: Full Orbit · Live on Stellar Testnet · Atomic XLM tips, creator handles &amp; verifiable Wasm source</p>
      <div class="links">
        <a id="lnk-contract" href="#" target="_blank" rel="noreferrer">Contract on Stellar Expert ↗</a>
        <a id="lnk-reg-contract" href="#" target="_blank" rel="noreferrer">Stellar Registry (contract) ↗</a>
        <a id="lnk-reg-wasm" href="#" target="_blank" rel="noreferrer">Stellar Registry (Wasm v0.1.0) ↗</a>
        <a id="lnk-gh" href="#" target="_blank" rel="noreferrer">GitHub source ↗</a>
        <a href="${GITHUB_REPO_URL}/blob/main/docs/SUBMISSION.md" target="_blank" rel="noreferrer">Judge checklist ↗</a>
      </div>
    </div>
    <div id="ver-badge" class="badge">Checking on-chain source…</div>
  </header>

  <div class="grid">
    <div class="card"><div class="kpi-label">Total tips on-chain</div><div class="kpi-val" id="kpi-tips">—</div><div class="kpi-sub" id="kpi-ledger">—</div></div>
    <div class="card"><div class="kpi-label">@linkora net creator earnings</div><div class="kpi-val" id="kpi-earned">—</div><div class="kpi-sub">Paid directly to creator via token transfer</div></div>
    <div class="card"><div class="kpi-label">Demo post gross volume</div><div class="kpi-val" id="kpi-post">—</div><div class="kpi-sub" id="kpi-post-id">full-orbit-demo-post</div></div>
    <div class="card"><div class="kpi-label">Protocol fee</div><div class="kpi-val" id="kpi-fee">—</div><div class="kpi-sub">Hard-capped at 5% by contract</div></div>
  </div>

  <div class="two">
    <div class="card">
      <h2>Send a real testnet tip</h2>
      <p class="small muted" style="margin-top:0">Executes <span class="mono">tip_handle</span> on the deployed Soroban contract. Tokens move atomically from an ephemeral, Friendbot-funded demo tipper (created in memory on this machine, no wallet extension needed) to the creator's address.</p>
      <label>Recipient handle (@handle)</label>
      <input id="tip-handle" value="linkora" maxlength="20" />
      <label>Amount (XLM, 0.5–100)</label>
      <input id="tip-amount" type="number" min="0.5" max="100" step="0.5" value="1.5" />
      <label>Message (max 200 chars, stored on-chain)</label>
      <input id="tip-msg" value="gm from Full Orbit live dashboard!" maxlength="200" />
      <div class="row" style="margin-top:14px; gap:12px;">
        <button id="btn-tip" style="margin-top:0">Send XLM tip on testnet</button>
        <button id="btn-refresh" class="ghost" style="margin-top:0">Refresh state</button>
      </div>
      <div id="tip-status" class="status"></div>
      <div class="kv small" style="margin-top:10px">
        <div class="muted">Demo tipper (ephemeral): <a id="lnk-tipper" href="#" target="_blank" rel="noreferrer" class="mono"></a></div>
        <div class="muted" style="margin-top:4px">Balance: <span id="tipper-bal">—</span> XLM (funded via Friendbot)</div>
      </div>
    </div>

    <div class="card">
      <h2>Handle lookup &amp; verified build details</h2>
      <label>Resolve any creator handle via <span class="mono">resolve_handle</span></label>
      <div class="row">
        <input id="lookup-input" placeholder="e.g. linkora" value="linkora" />
        <button id="btn-lookup" class="ghost">Resolve</button>
      </div>
      <div id="lookup-result" class="small" style="margin-top:10px"></div>

      <div style="margin-top:16px">
        <div class="kv"><div class="muted small">Contract ID</div><div class="mono" id="c-id">—</div></div>
        <div class="kv"><div class="muted small">On-chain Wasm sha256 (fetched via RPC)</div><div class="mono" id="c-wasm">—</div></div>
        <div class="kv"><div class="muted small">Embedded source_sha256 in Wasm (contractmetav0)</div><div class="mono" id="c-src">—</div></div>
        <div class="kv"><div class="muted small">Toolchain (embedded contractmetav0)</div><div class="mono" id="c-tool">—</div></div>
      </div>
    </div>
  </div>

  <div class="card">
    <h2>Live on-chain contract events <span class="pill">Soroban RPC getEvents</span></h2>
    <div class="feed-scroll">
      <table>
        <thead><tr><th>Event</th><th>Details</th><th>Ledger / time</th><th>Transaction</th></tr></thead>
        <tbody id="events-body"><tr><td colspan="4" class="muted">Loading on-chain events…</td></tr></tbody>
      </table>
    </div>
  </div>
</div>
<script>
const $ = (id) => document.getElementById(id);
const short = (s, n = 6) => s ? s.slice(0, n) + '…' + s.slice(-n) : '—';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

async function fetchState(force = false) {
  try {
    const r = await fetch('/api/state' + (force ? '?fresh=1' : ''));
    const s = await r.json();
    if (!r.ok) throw new Error(s.error || 'Failed to load state');

    const badge = $('ver-badge');
    if (s.verification.fullyVerified) {
      badge.className = 'badge ok';
      badge.textContent = '✓ Verified: on-chain Wasm == Registry & source hash';
    } else {
      badge.className = 'badge bad';
      badge.textContent = '✗ Source verification mismatch';
    }

    $('lnk-contract').href = s.links.contract;
    $('lnk-reg-contract').href = s.links.registryContract;
    $('lnk-reg-wasm').href = s.links.registryWasm;
    $('lnk-gh').href = s.links.github;
    $('lnk-tipper').href = s.links.tipperAccount;
    $('lnk-tipper').textContent = s.tipper.address;

    $('kpi-tips').textContent = s.stats.tipCount;
    $('kpi-ledger').textContent = 'Latest ledger ' + s.stats.latestLedger.toLocaleString();
    $('kpi-earned').textContent = s.stats.linkoraEarnedXlm + ' XLM';
    $('kpi-post').textContent = s.stats.referencePostTotalXlm + ' XLM';
    $('kpi-post-id').textContent = s.stats.referencePostId + ' (' + s.stats.referencePostTipCount + ' tips)';
    $('kpi-fee').textContent = (s.stats.feeBps / 100).toFixed(2) + '%';
    $('tipper-bal').textContent = s.tipper.balanceXlm;

    $('c-id').textContent = s.contractId;
    $('c-wasm').textContent = s.verification.onChainWasmSha256 + (s.verification.onChainWasmSha256 === s.verification.expectedWasmSha256 ? '  ✓ matches expected' : '  ✗ MISMATCH');
    $('c-src').textContent = (s.verification.contractMeta.source_sha256 || 'none') + (s.verification.embeddedSourceShaMatches ? '  ✓ matches repo archive' : '');
    const m = s.verification.contractMeta || {};
    $('c-tool').textContent = 'rustc ' + (m.rsver || '?') + ' · Soroban SDK ' + (m.rssdkver || '?').split('#')[0] + ' · CLI ' + (m.cliver || '?').split('#')[0];

    const rows = (s.events || []).map((e) => {
      let details = '';
      if (e.kind === 'tip') {
        details = '<b>' + esc(e.amountXlm) + ' XLM</b> tip to <span class="mono">' + esc(short(e.to, 4)) + '</span> on post <span class="mono">' + esc(e.postId) + '</span>';
      } else if (e.kind === 'handle') {
        details = 'Handle <b>@' + esc(e.handle || '') + '</b> registered for <span class="mono">' + esc(short(e.owner || e.from, 4)) + '</span>';
      } else {
        details = '<span class="mono">' + esc(e.kind) + '</span>';
      }
      return '<tr><td><span class="pill">' + esc(e.kind) + '</span></td><td>' + details + '</td><td class="small muted">' + esc(e.ledger) + '<br>' + esc(e.ledgerClosedAt || '') + '</td><td><a href="' + esc(e.explorerUrl) + '" target="_blank" rel="noreferrer" class="mono">' + esc(short(e.txHash, 8)) + ' ↗</a></td></tr>';
    });
    $('events-body').innerHTML = rows.join('') || '<tr><td colspan="4" class="muted">No recent events found.</td></tr>';
  } catch (err) {
    $('ver-badge').className = 'badge bad';
    $('ver-badge').textContent = 'RPC connection error — retrying…';
  }
}

$('btn-tip').addEventListener('click', async () => {
  const btn = $('btn-tip');
  const st = $('tip-status');
  btn.disabled = true;
  st.className = 'status';
  st.textContent = 'Submitting Soroban transaction to Stellar testnet (signing + confirmation takes ~5–10s)…';
  try {
    const r = await fetch('/api/tip', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        handle: $('tip-handle').value,
        amount: Number($('tip-amount').value),
        message: $('tip-msg').value,
      }),
    });
    const j = await r.json();
    if (!r.ok || !j.ok) throw new Error(j.error || 'Tip failed');
    st.className = 'status ok';
    st.innerHTML = '✓ Tip #' + esc(j.tipId) + ' confirmed in ledger ' + esc(j.ledger) + '! ' + esc(j.amountXlm) + ' XLM sent to @' + esc(j.recipientHandle) + '. <a href="' + esc(j.explorerUrl) + '" target="_blank" rel="noreferrer">View transaction on Stellar Expert ↗</a>';
    await fetchState(true);
  } catch (err) {
    st.className = 'status err';
    st.textContent = 'Error: ' + err.message;
  } finally {
    btn.disabled = false;
  }
});

$('btn-refresh').addEventListener('click', () => fetchState(true));

$('btn-lookup').addEventListener('click', async () => {
  const out = $('lookup-result');
  const h = $('lookup-input').value.trim();
  out.textContent = 'Querying contract…';
  try {
    const r = await fetch('/api/resolve?handle=' + encodeURIComponent(h));
    const j = await r.json();
    if (!j.ok) { out.innerHTML = '<span style="color:#f87171">' + esc(j.error) + '</span>'; return; }
    if (j.owner) {
      out.innerHTML = '✓ <b>@' + esc(j.handle) + '</b> resolves on-chain to<br><span class="mono">' + esc(j.owner) + '</span><br><a href="' + esc(j.explorerUrl) + '" target="_blank" rel="noreferrer">View account on Stellar Expert ↗</a>';
    } else {
      out.innerHTML = '<span class="muted">Handle "' + esc(j.handle) + '" is not registered yet (returned None).</span>';
    }
  } catch (e) { out.textContent = 'Error: ' + e.message; }
});
$('lookup-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('btn-lookup').click(); });

fetchState();
setInterval(() => fetchState(false), 10000);
</script>
</body>
</html>`;

const httpServer = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    if (url.pathname.startsWith('/api/')) {
      await handleApi(req, res, url);
      return;
    }
    if (url.pathname === '/' || url.pathname === '/index.html') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(HTML);
      return;
    }
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Not found');
  } catch (err) {
    sendJson(res, 500, { ok: false, error: err?.message || String(err) });
  }
});

httpServer.listen(PORT, BIND_HOST, () => {
  console.log(`Linkora Social Full Orbit dashboard running at http://localhost:${PORT}`);
  console.log(`Contract: ${contractExplorerUrl()}`);
  console.log('Fetching live on-chain state in the background…');
  getDashboardState(true).catch((e) => console.error('Initial state fetch warning:', e.message));
});
