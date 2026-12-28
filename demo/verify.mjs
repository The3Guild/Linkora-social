#!/usr/bin/env node
/**
 * Read-only verification of the deployed Linkora Social contract on Stellar testnet.
 *
 * - Confirms on-chain Wasm sha256 == published hash.
 * - Confirms Stellar Registry contract name & Wasm version resolve to this contract / hash (via RPC).
 * - Confirms the `contractmetav0` source_sha256 embedded in the on-chain Wasm matches the
 *   sha256 of `contracts/artifacts/linkora-social-source.tar.gz` committed in this repo.
 * - Reads live contract state (tip_count, config, @linkora handle, earnings, get_tip(1)/(2), events).
 * - With `--rebuild` (or automatically if Stellar CLI is on PATH): extracts the source archive
 *   to a temp dir, runs `stellar contract build --locked ...` and asserts the resulting Wasm
 *   is byte-for-byte identical to the Wasm fetched from the chain.
 *
 * Usage:
 *   npm run verify
 *   npm run verify -- --rebuild
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as StellarSdk from '@stellar/stellar-sdk';
import {
  ensureIpv4First,
  createServer,
  verifyOnChainCode,
  readContract,
  getRecentTipEvents,
  addressToScVal,
  nativeToScValString,
  u64ToScVal,
  withRetry,
} from './chain.mjs';
import {
  CONTRACT_ID,
  NATIVE_XLM_SAC,
  EXPECTED_WASM_HASH,
  EXPECTED_SOURCE_SHA256,
  REFERENCE_HANDLE,
  REFERENCE_CREATOR_ADDRESS,
  REFERENCE_DEMO_POST_ID,
  contractExplorerUrl,
  accountExplorerUrl,
  txExplorerUrl,
  REGISTRY_EXPLORER_CONTRACT_URL,
  REGISTRY_EXPLORER_WASM_URL,
  stroopsToXlm,
} from './config.mjs';

ensureIpv4First();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const archivePath = path.join(
  repoRoot,
  'contracts',
  'artifacts',
  'linkora-social-source.tar.gz',
);
const forceRebuild = process.argv.includes('--rebuild');

function findStellarCli() {
  const r = spawnSync('sh', ['-c', 'command -v stellar || which stellar'], {
    encoding: 'utf8',
  });
  const p = (r.stdout || '').trim();
  if (p) return p;
  const homeBin = path.join(os.homedir(), '.local', 'bin', 'stellar');
  if (fs.existsSync(homeBin)) return homeBin;
  return null;
}

function sha256Hex(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

async function main() {
  const server = createServer();
  console.log('Linkora Social — Read-only On-chain Verification (Stellar testnet)\n');

  // 1. On-chain Wasm + Stellar Registry + embedded metadata.
  const v = await verifyOnChainCode(server);
  assert.equal(v.wasmHashMatches, true, 'On-chain Wasm sha256 mismatch');
  console.log(`PASS  On-chain Wasm sha256 matches: ${v.onChainWasmSha256}`);
  console.log(`      Contract ID: ${v.contractId}`);
  console.log(`      Stellar Expert: ${contractExplorerUrl()}`);

  assert.equal(v.registryNameMatches, true, 'Registry contract name did not resolve to contract ID');
  assert.equal(v.registryWasmMatches, true, 'Registry published Wasm hash did not match');
  console.log(`PASS  Stellar Registry "${v.registryName}" -> ${v.registryResolvedContractId}`);
  console.log(`PASS  Stellar Registry "${v.registryWasmName}" Wasm hash -> ${v.registryWasmHash}`);
  console.log(`      Registry contract page: ${REGISTRY_EXPLORER_CONTRACT_URL}`);
  console.log(`      Registry Wasm page:     ${REGISTRY_EXPLORER_WASM_URL}`);

  assert.equal(v.embeddedSourceShaMatches, true, 'Embedded source_sha256 mismatch');
  console.log(`PASS  contractmetav0 source_sha256 embedded in Wasm: ${v.contractMeta.source_sha256}`);
  console.log(`      Build toolchain in contractmetav0: rustc ${v.contractMeta.rsver}, SDK ${v.contractMeta.rssdkver?.split('#')[0]}, CLI ${v.contractMeta.cliver?.split('#')[0]}, bldopt=${v.contractMeta.bldopt}`);

  // 2. Committed source archive hash matches on-chain embedded hash.
  if (fs.existsSync(archivePath)) {
    const archiveSha = sha256Hex(fs.readFileSync(archivePath));
    assert.equal(archiveSha, EXPECTED_SOURCE_SHA256);
    assert.equal(archiveSha, v.contractMeta.source_sha256);
    console.log(`PASS  Repo archive contracts/artifacts/linkora-social-source.tar.gz sha256 == on-chain source_sha256 (${archiveSha})`);
  } else {
    assert.equal(EXPECTED_SOURCE_SHA256, v.contractMeta.source_sha256);
    console.log('INFO  Source archive file not found next to demo/ (running standalone) — embedded hash still verified.');
  }

  // 3. Read live state from the contract.
  console.log('\nLive on-chain contract state:');
  const [tipCount, cfg, resolvedLinkora, creatorEarned, creatorTipCount, postTotal, postCount, tip1, tip2] =
    await Promise.all([
      readContract(server, 'tip_count'),
      readContract(server, 'get_config'),
      readContract(server, 'resolve_handle', [nativeToScValString(REFERENCE_HANDLE)]),
      readContract(server, 'creator_earned', [addressToScVal(REFERENCE_CREATOR_ADDRESS), addressToScVal(NATIVE_XLM_SAC)]),
      readContract(server, 'creator_tip_count', [addressToScVal(REFERENCE_CREATOR_ADDRESS)]),
      readContract(server, 'post_tip_total', [nativeToScValString(REFERENCE_DEMO_POST_ID), addressToScVal(NATIVE_XLM_SAC)]),
      readContract(server, 'post_tip_count', [nativeToScValString(REFERENCE_DEMO_POST_ID)]),
      readContract(server, 'get_tip', [u64ToScVal(1n)]),
      readContract(server, 'get_tip', [u64ToScVal(2n)]),
    ]);

  assert.equal(resolvedLinkora, REFERENCE_CREATOR_ADDRESS);
  assert.ok(tip1 && tip2, 'Initial demo tips #1 and #2 must exist on-chain');
  console.log(`  tip_count:              ${tipCount}`);
  console.log(`  fee_bps:                ${cfg.fee_bps} (admin/treasury ${cfg.treasury})`);
  console.log(`  resolve_handle(linkora): ${resolvedLinkora}`);
  console.log(`  creator_tip_count:      ${creatorTipCount}`);
  console.log(`  creator_earned (XLM):   ${stroopsToXlm(creatorEarned)}`);
  console.log(`  post_tip_total (${REFERENCE_DEMO_POST_ID}): ${stroopsToXlm(postTotal)} XLM across ${postCount} tips`);
  console.log(`  get_tip(1):             ${stroopsToXlm(tip1.net)} XLM net to creator — "${tip1.message}"`);
  console.log(`  get_tip(2):             ${stroopsToXlm(tip2.net)} XLM net to creator — "${tip2.message}"`);
  console.log(`  Creator Stellar Expert: ${accountExplorerUrl(REFERENCE_CREATOR_ADDRESS)}`);

  const { events } = await getRecentTipEvents(server, 10);
  const tipEvents = events.filter((e) => e.kind === 'tip');
  assert.ok(tipEvents.length >= 2, 'Expected at least the two initial tip events');
  console.log(`\nPASS  Found ${tipEvents.length} recent tip events via Soroban RPC getEvents:`);
  for (const e of tipEvents.slice(0, 5)) {
    console.log(`  tip #${e.id}: ${stroopsToXlm(e.amount)} XLM (post ${e.postId}) ledger ${e.ledger} ${txExplorerUrl(e.txHash)}`);
  }

  // 4. Reproducible rebuild check.
  const stellarCli = findStellarCli();
  const shouldRebuild = forceRebuild || Boolean(stellarCli);
  if (!shouldRebuild) {
    console.log('\nSKIP  Local Wasm rebuild (Stellar CLI not found on PATH).');
    console.log('      To run a full independent byte-identical rebuild from source, install Stellar CLI 30.0.1');
    console.log('      + Rust wasm32v1-none target and run: npm run verify -- --rebuild');
    console.log('\nALL READ-ONLY CHECKS PASSED.');
    return;
  }

  console.log(`\nRunning independent source rebuild with ${stellarCli} ...`);
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'linkora-rebuild-'));
  try {
    let buildDir;
    if (fs.existsSync(archivePath)) {
      const untar = spawnSync('tar', ['xzf', archivePath, '-C', tmpDir], { encoding: 'utf8' });
      assert.equal(untar.status, 0, `tar extraction failed: ${untar.stderr}`);
      buildDir = path.join(tmpDir, 'source');
    } else {
      // Fallback: build from contracts/linkora-social in the repo.
      buildDir = path.join(repoRoot, 'contracts', 'linkora-social');
    }

    const build = spawnSync(
      stellarCli,
      [
        'contract',
        'build',
        '--locked',
        '--meta',
        `source_sha256=${EXPECTED_SOURCE_SHA256}`,
        '--meta',
        'bldopt=--locked',
      ],
      { cwd: buildDir, encoding: 'utf8', env: { ...process.env, PATH: `${path.dirname(stellarCli)}:${process.env.PATH || ''}` } },
    );
    if (build.status !== 0) {
      throw new Error(`stellar contract build failed:\n${build.stdout}\n${build.stderr}`);
    }
    const builtWasmPath = path.join(buildDir, 'target', 'wasm32v1-none', 'release', 'linkora_social.wasm');
    const builtBytes = fs.readFileSync(builtWasmPath);
    const builtHash = sha256Hex(builtBytes);
    const onChainBytes = await withRetry(() => server.getContractWasmByContractId(CONTRACT_ID));

    assert.equal(builtHash, EXPECTED_WASM_HASH);
    assert.equal(builtBytes.length, onChainBytes.length, 'Wasm byte length differs');
    assert.ok(builtBytes.equals(Buffer.from(onChainBytes)), 'Built Wasm differs from on-chain Wasm');

    console.log(`PASS  Rebuilt Wasm sha256: ${builtHash}`);
    console.log('PASS  Rebuilt Wasm is BYTE-FOR-BYTE IDENTICAL to the Wasm deployed on Stellar testnet.');
    console.log('\nALL VERIFICATION CHECKS PASSED (on-chain hashes, Stellar Registry, source archive, independent rebuild).');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(`\nVERIFICATION FAILED: ${err?.message || err}`);
  process.exit(1);
});
