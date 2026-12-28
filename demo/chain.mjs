// Low-level Stellar testnet helpers built on @stellar/stellar-sdk v17.
// Pure JavaScript — no Rust toolchain, wallet extension, MongoDB, or Expo required.

import dns from 'node:dns';
import net from 'node:net';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import * as StellarSdk from '@stellar/stellar-sdk';
import {
  SOROBAN_RPC_URL,
  FRIENDBOT_URL,
  NETWORK,
  CONTRACT_ID,
  STELLAR_REGISTRY_CONTRACT_ID,
  REGISTRY_CONTRACT_NAME,
  REGISTRY_WASM_NAME,
  REGISTRY_VERSION,
  NATIVE_XLM_SAC,
  EXPECTED_WASM_HASH,
  EXPECTED_SOURCE_SHA256,
  STROOPS_PER_XLM,
} from './config.mjs';

/**
 * Some Linux/macOS networks have broken IPv6 routes. Node's fetch (undici) can
 * attempt IPv6 first and intermittently throw `fetch failed`. Re-executing Node
 * with `--dns-result-order=ipv4first` (before undici initializes) fixes this
 * reliably across platforms (Linux, macOS, Windows, any shell, npm or pnpm).
 */
export function ensureIpv4First() {
  const flag = '--dns-result-order=ipv4first';
  const hasFlag =
    process.execArgv.some((a) => a.includes('dns-result-order')) ||
    (process.env.NODE_OPTIONS || '').includes('dns-result-order');
  if (!hasFlag && !process.env.LINKORA_IPV4_REEXEC && process.argv[1]) {
    dns.setDefaultResultOrder('ipv4first');
    const result = spawnSync(
      process.execPath,
      [flag, ...process.execArgv, process.argv[1], ...process.argv.slice(2)],
      {
        stdio: 'inherit',
        env: { ...process.env, LINKORA_IPV4_REEXEC: '1' },
      },
    );
    process.exit(result.status ?? 1);
  }
  dns.setDefaultResultOrder('ipv4first');
}

// Disable Happy Eyeballs auto-family switching: on networks with broken IPv6 routes
// or slow first SYNs, Node's autoSelectFamily can abort IPv4 sockets and throw
// AggregateError (ETIMEDOUT + ENETUNREACH) even though curl succeeds. With IPv4
// DNS ordered first and autoSelectFamily disabled, Node connects like curl does.
try {
  net.setDefaultAutoSelectFamily(false);
} catch {
  // Older Node versions without net.setDefaultAutoSelectFamily.
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Retry transient network errors (`fetch failed`, socket resets, timeouts). */
export async function withRetry(fn, { retries = 5, baseDelayMs = 600, label = 'RPC call' } = {}) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      const msg = String(err?.message || err);
      const isTransient =
        /fetch failed|ECONNRESET|ETIMEDOUT|EAI_AGAIN|socket hang up|timeout|network|502|503|504|429/i.test(
          msg,
        );
      if (!isTransient || attempt === retries) break;
      await sleep(baseDelayMs * Math.pow(1.8, attempt));
    }
  }
  throw new Error(`${label} failed after retries: ${lastErr?.message || lastErr}`);
}

export function createServer() {
  return new StellarSdk.rpc.Server(SOROBAN_RPC_URL, { timeout: 30000 });
}

export function scValToNative(scval) {
  return StellarSdk.scValToNative(scval);
}

/** Convert BigInt/number/string safely to JSON-serializable string for big ints. */
export function jsonSafe(value) {
  return JSON.parse(
    JSON.stringify(value, (_, v) => {
      if (typeof v === 'bigint') return v.toString();
      if (v instanceof Uint8Array) return Buffer.from(v).toString('hex');
      if (v instanceof StellarSdk.Address) return v.toString();
      return v;
    }),
  );
}

/**
 * Simulate a read-only contract call via Soroban RPC (no signing, no network fees).
 * Uses sequence "0" account so any funded G-address can be used as the simulator source.
 */
export async function readContract(server, method, args = [], contractId = CONTRACT_ID) {
  const simSource = new StellarSdk.Account(
    'GBPONAGI55WMCMZFU2XIAY6IOV72G4BA2YYHWVJL7BEJKFG6SMEYOUEC',
    '0',
  );
  const contract = new StellarSdk.Contract(contractId);
  const tx = new StellarSdk.TransactionBuilder(simSource, {
    fee: '100',
    networkPassphrase: StellarSdk.Networks.TESTNET,
  })
    .addOperation(contract.call(method, ...args))
    .setTimeout(30)
    .build();

  const sim = await withRetry(() => server.simulateTransaction(tx), {
    label: `simulate ${method}`,
  });
  if (StellarSdk.rpc.Api.isSimulationError(sim)) {
    throw new Error(`Simulation of ${method} failed: ${sim.error}`);
  }
  if (!sim.result) {
    throw new Error(`Simulation of ${method} returned no result`);
  }
  return StellarSdk.scValToNative(sim.result.retval);
}

/**
 * Build, simulate (assemble auth + fees), sign, submit, and confirm a contract invocation.
 */
export async function invokeContract(server, signerKeypair, method, args = [], contractId = CONTRACT_ID) {
  const publicKey = signerKeypair.publicKey();
  const sourceAccount = await withRetry(() => server.getAccount(publicKey), {
    label: `load account ${publicKey}`,
  });
  const contract = new StellarSdk.Contract(contractId);

  const tx = new StellarSdk.TransactionBuilder(sourceAccount, {
    fee: '1000000', // 0.1 XLM max inclusion fee — Soroban resources dominate fees on testnet
    networkPassphrase: StellarSdk.Networks.TESTNET,
  })
    .addOperation(contract.call(method, ...args))
    .setTimeout(90)
    .build();

  let prepared;
  try {
    prepared = await withRetry(() => server.prepareTransaction(tx), {
      label: `prepare ${method}`,
      retries: 4,
    });
  } catch (err) {
    throw new Error(`${method} simulation rejected: ${err?.message || err}`);
  }

  prepared.sign(signerKeypair);
  const sent = await withRetry(() => server.sendTransaction(prepared), {
    label: `send ${method}`,
  });
  if (sent.status === 'ERROR') {
    throw new Error(
      `${method} submission failed: ${JSON.stringify(jsonSafe(sent.errorResult || sent))}`,
    );
  }

  let result = await withRetry(() => server.getTransaction(sent.hash), {
    label: `getTransaction ${method}`,
  });
  const started = Date.now();
  while (result.status === 'NOT_FOUND') {
    if (Date.now() - started > 60000) {
      throw new Error(`${method} tx ${sent.hash} not found after 60s`);
    }
    await sleep(1500);
    result = await withRetry(() => server.getTransaction(sent.hash), {
      label: `poll tx ${method}`,
    });
  }

  if (result.status !== 'SUCCESS') {
    const diag = result.diagnosticEventsXdr
      ? result.diagnosticEventsXdr
          .map((x) => {
            try {
              return JSON.stringify(scValToNative(x.inContract ? x.value : x));
            } catch {
              return '';
            }
          })
          .join(' ')
      : '';
    throw new Error(`${method} tx ${sent.hash} ended with ${result.status}. ${diag.slice(0, 300)}`);
  }

  const nativeReturn = result.returnValue ? StellarSdk.scValToNative(result.returnValue) : null;
  return {
    hash: sent.hash,
    ledger: result.ledger,
    feeCharged: BigInt(result.feeCharged || 0),
    returnValue: nativeReturn,
    returnJson: jsonSafe(nativeReturn),
  };
}

/** Fund a testnet G-address with XLM via Stellar Friendbot. */
export async function fundWithFriendbot(address) {
  const url = `${FRIENDBOT_URL}?addr=${encodeURIComponent(address)}`;
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const res = await fetch(url);
      const body = await res.json();
      if (res.ok && body.hash) {
        return body.hash;
      }
      // Already funded or rate-limited: if account exists on-chain, treat as funded.
      if (res.status === 400 && /exist|already|claimable|create account/i.test(JSON.stringify(body))) {
        return null;
      }
      await sleep(1500 * (attempt + 1));
    } catch {
      await sleep(1500 * (attempt + 1));
    }
  }
  throw new Error(`Friendbot funding failed for ${address}`);
}

export function nativeToScValString(s) {
  return StellarSdk.nativeToScVal(String(s), { type: 'string' });
}

export function addressToScVal(address) {
  return new StellarSdk.Address(address).toScVal();
}

export function u64ToScVal(n) {
  return StellarSdk.nativeToScVal(BigInt(n), { type: 'u64' });
}

export function i128ToScVal(n) {
  return StellarSdk.nativeToScVal(BigInt(n), { type: 'i128' });
}

export function xlmToStroops(xlm) {
  const n = Number(xlm);
  if (!Number.isFinite(n)) throw new Error('Invalid XLM amount');
  const scaled = Math.round(n * 1_000_000); // 6 decimals precision
  return (BigInt(scaled) * STROOPS_PER_XLM) / 1_000_000n;
}

export async function getSacBalance(server, holder, tokenAddress = NATIVE_XLM_SAC) {
  const val = await readContract(server, 'balance', [addressToScVal(holder)], tokenAddress);
  return BigInt(val);
}

/** Parse contractmetav0 custom sections from a compiled Wasm binary (SEP-46). */
export function parseContractMeta(wasmBytes) {
  const buf = Buffer.from(wasmBytes);
  let offset = 8; // skip \0asm + version
  const readU32Leb = () => {
    let result = 0;
    let shift = 0;
    while (offset < buf.length) {
      const b = buf[offset++];
      result |= (b & 0x7f) << shift;
      if ((b & 0x80) === 0) break;
      shift += 7;
    }
    return result >>> 0;
  };
  const meta = {};
  while (offset < buf.length) {
    const sectionId = buf[offset++];
    const sectionSize = readU32Leb();
    const sectionEnd = offset + sectionSize;
    if (sectionId === 0) {
      const nameLen = readU32Leb();
      const name = buf.subarray(offset, offset + nameLen).toString('utf8');
      offset += nameLen;
      if (name === 'contractmetav0') {
        const payload = buf.subarray(offset, sectionEnd);
        // contractmetav0 entries are XDR ScVal symbol/string pairs (len + bytes + 4-byte align).
        const strings = [];
        for (let i = 0; i + 4 <= payload.length; ) {
          const len = payload.readUInt32BE(i);
          if (len >= 1 && len <= 200 && i + 4 + len <= payload.length) {
            const slice = payload.subarray(i + 4, i + 4 + len);
            const printable = slice.every((c) => c >= 0x20 && c <= 0x7e);
            if (printable) {
              strings.push(slice.toString('utf8'));
              i += 4 + Math.ceil(len / 4) * 4;
              continue;
            }
          }
          i += 4;
        }
        for (let i = 0; i + 1 < strings.length; i += 2) {
          meta[strings[i]] = strings[i + 1];
        }
      }
    }
    offset = sectionEnd;
  }
  return meta;
}

/** Full on-chain verification of Wasm code hash, embedded build metadata, and Registry name. */
export async function verifyOnChainCode(server) {
  const wasmBytes = await withRetry(
    () => server.getContractWasmByContractId(CONTRACT_ID),
    { label: 'fetch on-chain Wasm' },
  );

  const wasmHashHex = crypto.createHash('sha256').update(wasmBytes).digest('hex');
  const sep46Meta = parseContractMeta(wasmBytes);

  // Registry stores unverified contracts without the "unverified/" path prefix.
  const bareContractName = REGISTRY_CONTRACT_NAME.replace(/^unverified\//, '');
  const bareWasmName = REGISTRY_WASM_NAME.replace(/^unverified\//, '');

  // Resolve contract name directly on-chain from the Stellar Registry contract via RPC.
  let registryResolvedId = null;
  let registryError = null;
  try {
    registryResolvedId = await readContract(
      server,
      'fetch_contract_id',
      [nativeToScValString(bareContractName)],
      STELLAR_REGISTRY_CONTRACT_ID,
    );
  } catch (err) {
    registryError = err?.message || String(err);
  }

  // Resolve published Wasm hash by (wasm_name, version) directly on-chain from the Registry.
  let registryWasmHash = null;
  try {
    const val = await readContract(
      server,
      'fetch_hash',
      [nativeToScValString(bareWasmName), nativeToScValString(REGISTRY_VERSION)],
      STELLAR_REGISTRY_CONTRACT_ID,
    );
    registryWasmHash = val ? Buffer.from(val).toString('hex') : null;
  } catch {
    registryWasmHash = null;
  }

  const metaSourceShaMatches = sep46Meta.source_sha256 === EXPECTED_SOURCE_SHA256;
  const registryWasmMatches = registryWasmHash === EXPECTED_WASM_HASH;

  return {
    contractId: CONTRACT_ID,
    onChainWasmSha256: wasmHashHex,
    expectedWasmSha256: EXPECTED_WASM_HASH,
    wasmHashMatches: wasmHashHex === EXPECTED_WASM_HASH,
    wasmByteLength: wasmBytes.length,
    contractMeta: sep46Meta,
    expectedSourceSha256: EXPECTED_SOURCE_SHA256,
    embeddedSourceShaMatches: metaSourceShaMatches,
    registryName: REGISTRY_CONTRACT_NAME,
    registryWasmName: `${REGISTRY_WASM_NAME}@${REGISTRY_VERSION}`,
    registryResolvedContractId: registryResolvedId,
    registryNameMatches: registryResolvedId === CONTRACT_ID,
    registryError,
    registryWasmHash,
    registryWasmMatches,
    fullyVerified:
      wasmHashHex === EXPECTED_WASM_HASH &&
      registryResolvedId === CONTRACT_ID &&
      metaSourceShaMatches &&
      (registryWasmHash === null || registryWasmMatches),
  };
}

/**
 * Fetch recent contract events. Soroban RPC scans bounded ledger ranges per request,
 * so we paginate via the returned cursor across a ~2-day window and return newest first.
 */
export async function getRecentTipEvents(server, limit = 15) {
  const latest = await withRetry(() => server.getLatestLedger(), {
    label: 'getLatestLedger',
  });
  const desiredStart = Math.max(1, latest.sequence - 30_000); // ~1.7 days of ledgers
  const filters = [{ type: 'contract', contractIds: [CONTRACT_ID] }];

  const rawEvents = [];
  let cursor = null;
  let prevCursor = null;

  for (let page = 0; page < 40; page++) {
    const req = cursor
      ? { cursor, limit: 100, filters }
      : { startLedger: desiredStart, limit: 100, filters };
    const resp = await withRetry(() => server.getEvents(req), {
      label: 'getEvents',
    });
    rawEvents.push(...(resp.events || []));
    prevCursor = cursor;
    cursor = resp.cursor || null;

    // When RPC has scanned up to the chain tip, the cursor stops advancing.
    if (!cursor || cursor === prevCursor || rawEvents.length >= 500) {
      break;
    }
  }

  // De-duplicate by event id (in case cursor overlap occurs) and sort newest first.
  const seen = new Set();
  const deduped = [];
  for (const e of rawEvents) {
    if (e.id && seen.has(e.id)) continue;
    if (e.id) seen.add(e.id);
    deduped.push(e);
  }
  deduped.sort((a, b) => b.ledger - a.ledger);

  const events = deduped.slice(0, limit).map((e) => {
    const topics = e.topic.map((t) => jsonSafe(StellarSdk.scValToNative(t)));
    const data = jsonSafe(StellarSdk.scValToNative(e.value));
    const firstTopic = Array.isArray(topics[0]) ? topics[0][1] : topics[0];
    const kind = typeof firstTopic === 'string' ? firstTopic : 'event';
    const from = typeof topics[1] === 'string' ? topics[1] : null;
    const to = typeof topics[2] === 'string' ? topics[2] : null;
    let decoded = { rawData: data };
    if (kind === 'tip' && Array.isArray(data)) {
      const [id, token, postId, amount, fee, net] = data;
      decoded = { id, token, postId, amount, fee, net };
    } else if (kind === 'handle' && typeof data === 'string') {
      decoded = { handle: data, owner: from };
    }
    return {
      kind,
      from,
      to,
      txHash: e.txHash,
      ledger: e.ledger,
      ledgerClosedAt: e.ledgerClosedAt || null,
      ...decoded,
    };
  });

  return {
    latestLedger: latest.sequence,
    queriedFromLedger: desiredStart,
    events,
  };
}

export { NETWORK };
