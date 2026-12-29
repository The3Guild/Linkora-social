#!/usr/bin/env node
/**
 * Linkora Social — One-command live Stellar testnet demo (Stellar Hacks: Full Orbit).
 *
 * Runs entirely from Node.js (>=22.12) — no Rust toolchain, no wallet browser extension,
 * no MongoDB, and no Expo needed. It executes REAL, signed transactions on Stellar testnet
 * against the deployed Linkora Social Soroban contract and verifies every balance,
 * fee split, handle mapping, and counter on-chain.
 *
 * Usage:
 *   npm install   (inside demo/, or run `npm run demo` from the repo root)
 *   npm run demo
 */
import assert from 'node:assert/strict';
import * as StellarSdk from '@stellar/stellar-sdk';
import {
  ensureIpv4First,
  createServer,
  verifyOnChainCode,
  readContract,
  invokeContract,
  fundWithFriendbot,
  getSacBalance,
  addressToScVal,
  nativeToScValString,
  i128ToScVal,
  getRecentTipEvents,
} from './chain.mjs';
import {
  CONTRACT_ID,
  NATIVE_XLM_SAC,
  REGISTRY_WASM_NAME,
  REGISTRY_VERSION,
  STROOPS_PER_XLM,
  REGISTRY_EXPLORER_CONTRACT_URL,
  REGISTRY_EXPLORER_WASM_URL,
  contractExplorerUrl,
  accountExplorerUrl,
  stroopsToXlm,
  txExplorerUrl as txExplorerUrlFor,
} from './config.mjs';

ensureIpv4First();

const c = {
  reset: '\x1b[0m',
  bold: '\x1b[1m',
  dim: '\x1b[2m',
  green: '\x1b[32m',
  cyan: '\x1b[36m',
  yellow: '\x1b[33m',
  red: '\x1b[31m',
};

function logHeader(title) {
  console.log(`\n${c.bold}${c.cyan}=== ${title} ===${c.reset}`);
}

function logOk(msg) {
  console.log(`${c.green}✓${c.reset} ${msg}`);
}

function logInfo(label, value) {
  console.log(`  ${c.dim}${label}:${c.reset} ${value}`);
}

function logLink(label, url) {
  console.log(`  ${c.dim}${label}:${c.reset} ${c.cyan}${url}${c.reset}`);
}

function makeHandle() {
  const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let suffix = '';
  for (let i = 0; i < 4; i++) {
    suffix += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return `orbit_${suffix}`; // 10 chars, starts with letter, lowercase + underscore + digits
}

async function expectSimulationFailure(server, signer, method, args) {
  const sourceAccount = await server.getAccount(signer.publicKey());
  const contract = new StellarSdk.Contract(CONTRACT_ID);
  const tx = new StellarSdk.TransactionBuilder(sourceAccount, {
    fee: '1000000',
    networkPassphrase: StellarSdk.Networks.TESTNET,
  })
    .addOperation(contract.call(method, ...args))
    .setTimeout(60)
    .build();

  try {
    const sim = await server.simulateTransaction(tx);
    if (StellarSdk.rpc.Api.isSimulationError(sim)) {
      return String(sim.error);
    }
    throw new Error(`${method} unexpectedly simulated successfully!`);
  } catch (err) {
    const msg = String(err?.message || err);
    if (msg.includes('unexpectedly simulated successfully')) throw err;
    return msg;
  }
}

async function main() {
  const startedAt = Date.now();
  const server = createServer();

  console.log(`${c.bold}Linkora Social — Live Stellar Testnet Demo${c.reset}`);
  console.log(`${c.dim}Stellar Hacks: Full Orbit · Atomic Soroban tipping, creator handles & verifiable source${c.reset}`);

  // 0. Verify on-chain code & Stellar Registry name before sending a single stroop.
  logHeader('0. Verify deployed contract code & Stellar Registry identity');
  const verification = await verifyOnChainCode(server);
  logInfo('Contract ID', CONTRACT_ID);
  logLink('Stellar Expert contract', contractExplorerUrl());
  logLink('Stellar Registry contract', REGISTRY_EXPLORER_CONTRACT_URL);
  logLink('Stellar Registry Wasm', REGISTRY_EXPLORER_WASM_URL);
  logInfo('On-chain Wasm sha256', verification.onChainWasmSha256);
  logInfo('Embedded source_sha256', verification.contractMeta.source_sha256 || '(none)');
  assert.equal(verification.wasmHashMatches, true, 'On-chain Wasm hash mismatch');
  assert.equal(verification.registryNameMatches, true, 'Stellar Registry name does not resolve to this contract');
  assert.equal(verification.embeddedSourceShaMatches, true, 'Embedded source archive sha256 mismatch');
  logOk('On-chain Wasm hash, Stellar Registry name, and Registry Wasm hash all match published build.');

  const config = await readContract(server, 'get_config');
  const treasuryAddress = config.treasury;
  const feeBps = Number(config.fee_bps);
  logInfo('Protocol fee (bps)', String(feeBps));
  logInfo('Treasury address', treasuryAddress);

  // 1. Generate fresh ephemeral accounts & fund with Friendbot.
  logHeader('1. Create & fund two brand-new testnet identities');
  const creatorKp = StellarSdk.Keypair.random();
  const tipperKp = StellarSdk.Keypair.random();
  const creatorAddr = creatorKp.publicKey();
  const tipperAddr = tipperKp.publicKey();

  logInfo('Creator (fresh)', creatorAddr);
  logInfo('Tipper (fresh)', tipperAddr);
  logLink('Creator account', accountExplorerUrl(creatorAddr));
  logLink('Tipper account', accountExplorerUrl(tipperAddr));

  const [creatorFundHash, tipperFundHash] = await Promise.all([
    fundWithFriendbot(creatorAddr),
    fundWithFriendbot(tipperAddr),
  ]);
  if (creatorFundHash) logLink('Creator Friendbot funding tx', txExplorerUrlFor(creatorFundHash));
  if (tipperFundHash) logLink('Tipper Friendbot funding tx', txExplorerUrlFor(tipperFundHash));
  logOk('Both accounts funded with testnet XLM via Stellar Friendbot.');

  // Fund tipper into XLM SAC balance (native XLM balance lives in the account; SAC wraps native XLM).
  // Note: Classic XLM held in the Stellar account IS held by the Stellar Asset Contract automatically
  // (native XLM's SAC balance is the account's XLM balance), so no wrapping step is needed.
  const tipperStartSac = await getSacBalance(server, tipperAddr);
  logInfo('Tipper XLM SAC balance', `${stroopsToXlm(tipperStartSac)} XLM`);

  // 2. Register a unique creator handle.
  logHeader('2. Register human-readable creator handle (register_handle)');
  const handle = makeHandle();
  const handlePre = await readContract(server, 'resolve_handle', [nativeToScValString(handle)]);
  assert.equal(handlePre, null, 'Random handle should not exist yet');

  const regTx = await invokeContract(server, creatorKp, 'register_handle', [
    addressToScVal(creatorAddr),
    nativeToScValString(handle),
  ]);
  logOk(`Registered handle "${handle}" -> ${creatorAddr} (tx ledger ${regTx.ledger})`);
  logLink('register_handle tx', txExplorerUrlFor(regTx.hash));

  const resolved = await readContract(server, 'resolve_handle', [nativeToScValString(handle)]);
  const ownerHandle = await readContract(server, 'handle_of', [addressToScVal(creatorAddr)]);
  assert.equal(resolved, creatorAddr, 'resolve_handle returned wrong address');
  assert.equal(ownerHandle, handle, 'handle_of returned wrong handle');
  logOk('resolve_handle and handle_of read back the exact mapping from chain.');

  // 3. Direct tip in native XLM via Stellar Asset Contract.
  logHeader('3. Atomic direct tip via tip() in XLM (Stellar Asset Contract)');
  const tipCountBefore = BigInt(await readContract(server, 'tip_count'));
  const creatorEarnedBefore = BigInt(
    await readContract(server, 'creator_earned', [addressToScVal(creatorAddr), addressToScVal(NATIVE_XLM_SAC)]),
  );
  const creatorBalBefore = await getSacBalance(server, creatorAddr);
  const tipperBalBefore = await getSacBalance(server, tipperAddr);
  const treasuryBalBefore = await getSacBalance(server, treasuryAddress);

  const amount1 = 12n * STROOPS_PER_XLM; // 12 XLM
  const fee1 = (amount1 * BigInt(feeBps)) / 10_000n;
  const net1 = amount1 - fee1;
  const postId = `judge-cli-${Date.now().toString(36)}`;
  const message1 = 'Direct atomic tip from judge CLI demo!';

  const tip1Tx = await invokeContract(server, tipperKp, 'tip', [
    addressToScVal(tipperAddr),
    addressToScVal(creatorAddr),
    addressToScVal(NATIVE_XLM_SAC),
    nativeToScValString(postId),
    i128ToScVal(amount1),
    nativeToScValString(message1),
  ]);
  const tipId1 = BigInt(tip1Tx.returnValue);
  assert.equal(tipId1, tipCountBefore + 1n, 'Tip ID should be sequential');
  logOk(`tip() succeeded — tip #${tipId1} in ledger ${tip1Tx.ledger}`);
  logLink('tip tx (Stellar Expert)', txExplorerUrlFor(tip1Tx.hash));

  const creatorBalAfter1 = await getSacBalance(server, creatorAddr);
  const tipperBalAfter1 = await getSacBalance(server, tipperAddr);
  const treasuryBalAfter1 = await getSacBalance(server, treasuryAddress);

  assert.equal(creatorBalAfter1 - creatorBalBefore, net1, 'Creator balance delta != net tip');
  // Tipper (as tx source) pays gross tip + Stellar network resource/inclusion fee.
  const tipperTotalSpent = tipperBalBefore - tipperBalAfter1;
  const networkFeeSpent = tipperTotalSpent - amount1;
  assert.ok(networkFeeSpent >= 0n, 'Tipper must spend at least the gross tip amount');
  assert.equal(treasuryBalAfter1 - treasuryBalBefore, fee1, 'Treasury balance delta != protocol fee');
  logOk(
    `Balances verified on-chain: creator +${stroopsToXlm(net1)} XLM (net), treasury +${stroopsToXlm(fee1)} XLM (fee), tipper -${stroopsToXlm(amount1)} XLM transfer (-${stroopsToXlm(networkFeeSpent)} XLM Stellar network fee)`,
  );

  // 4. Tip by handle (@handle) — no address needed.
  logHeader('4. Tip creator by handle via tip_handle()');
  const amount2 = 8n * STROOPS_PER_XLM; // 8 XLM
  const fee2 = (amount2 * BigInt(feeBps)) / 10_000n;
  const net2 = amount2 - fee2;
  const message2 = `Tipping @${handle} by handle!`;

  const tip2Tx = await invokeContract(server, tipperKp, 'tip_handle', [
    addressToScVal(tipperAddr),
    nativeToScValString(handle),
    addressToScVal(NATIVE_XLM_SAC),
    nativeToScValString(postId),
    i128ToScVal(amount2),
    nativeToScValString(message2),
  ]);
  const tipId2 = BigInt(tip2Tx.returnValue);
  assert.equal(tipId2, tipCountBefore + 2n, 'Second tip ID should increment by 1');
  logOk(`tip_handle("${handle}") succeeded — tip #${tipId2} in ledger ${tip2Tx.ledger}`);
  logLink('tip_handle tx (Stellar Expert)', txExplorerUrlFor(tip2Tx.hash));

  // 5. Verify aggregated read models & stored tip receipts.
  logHeader('5. Verify on-chain receipts, creator earnings & post aggregates');
  const [tipCountAfter, postTipCount, postTipTotal, creatorEarned, creatorTipCount, rec1, rec2] =
    await Promise.all([
      readContract(server, 'tip_count'),
      readContract(server, 'post_tip_count', [nativeToScValString(postId)]),
      readContract(server, 'post_tip_total', [nativeToScValString(postId), addressToScVal(NATIVE_XLM_SAC)]),
      readContract(server, 'creator_earned', [addressToScVal(creatorAddr), addressToScVal(NATIVE_XLM_SAC)]),
      readContract(server, 'creator_tip_count', [addressToScVal(creatorAddr)]),
      readContract(server, 'get_tip', [StellarSdk.nativeToScVal(tipId1, { type: 'u64' })]),
      readContract(server, 'get_tip', [StellarSdk.nativeToScVal(tipId2, { type: 'u64' })]),
    ]);

  assert.equal(BigInt(tipCountAfter), tipCountBefore + 2n);
  assert.equal(Number(postTipCount), 2);
  assert.equal(BigInt(postTipTotal), amount1 + amount2);
  assert.equal(BigInt(creatorEarned) - creatorEarnedBefore, net1 + net2);
  assert.equal(Number(creatorTipCount), 2);

  assert.equal(rec1.post_id, postId);
  assert.equal(rec1.message, message1);
  assert.equal(rec1.amount, amount1);
  assert.equal(rec1.fee, fee1);
  assert.equal(rec1.net, net1);
  assert.equal(rec1.from, tipperAddr);
  assert.equal(rec1.to, creatorAddr);

  assert.equal(rec2.post_id, postId);
  assert.equal(rec2.message, message2);
  assert.equal(rec2.net, net2);

  logOk(`tip_count: ${tipCountBefore} -> ${tipCountAfter}`);
  logOk(`post_tip_count("${postId}"): ${postTipCount}, post_tip_total: ${stroopsToXlm(postTipTotal)} XLM`);
  logOk(`creator_earned: ${stroopsToXlm(creatorEarned)} XLM (delta +${stroopsToXlm(net1 + net2)} XLM)`);
  logOk(`get_tip(${tipId1}) & get_tip(${tipId2}) match exact amounts, fees, messages, and addresses.`);

  // 6. Negative tests — prove invalid tips revert atomically without moving tokens.
  logHeader('6. Atomic safety checks (invalid tips must revert without moving funds)');
  const tipperBalBeforeReject = await getSacBalance(server, tipperAddr);
  const tipCountBeforeReject = BigInt(await readContract(server, 'tip_count'));

  const zeroErr = await expectSimulationFailure(server, tipperKp, 'tip', [
    addressToScVal(tipperAddr),
    addressToScVal(creatorAddr),
    addressToScVal(NATIVE_XLM_SAC),
    nativeToScValString(postId),
    i128ToScVal(0n),
    nativeToScValString('zero should fail'),
  ]);
  logOk(`amount = 0 rejected at simulation: ${zeroErr.split('\n')[0].slice(0, 110)}`);

  const selfErr = await expectSimulationFailure(server, tipperKp, 'tip', [
    addressToScVal(tipperAddr),
    addressToScVal(tipperAddr),
    addressToScVal(NATIVE_XLM_SAC),
    nativeToScValString(postId),
    i128ToScVal(STROOPS_PER_XLM),
    nativeToScValString('self tip should fail'),
  ]);
  logOk(`self-tip rejected at simulation: ${selfErr.split('\n')[0].slice(0, 110)}`);

  const tipperFinalBal = await getSacBalance(server, tipperAddr);
  const tipCountFinal = BigInt(await readContract(server, 'tip_count'));
  // Note: failed simulations never submit transactions, so no funds or network fees are charged.
  assert.equal(tipperFinalBal, tipperBalBeforeReject, 'Failed tips must not deduct funds');
  assert.equal(tipCountFinal, tipCountBeforeReject, 'Failed tips must not increment tip_count');
  logOk('Post-rejection state unchanged: balances and tip_count untouched by failed attempts.');

  // Recent on-chain event log confirmation
  const { events } = await getRecentTipEvents(server, 5);
  const foundTip1 = events.some((e) => e.txHash === tip1Tx.hash);
  const foundTip2 = events.some((e) => e.txHash === tip2Tx.hash);
  logOk(`Soroban RPC getEvents indexed our tip txs (direct: ${foundTip1}, handle: ${foundTip2}).`);

  const elapsedSec = ((Date.now() - startedAt) / 1000).toFixed(1);
  console.log(`\n${c.bold}${c.green}ALL CHECKS PASSED in ${elapsedSec}s — real funds moved atomically on Stellar testnet.${c.reset}`);
  console.log(`\n${c.bold}Summary of verifiable links:${c.reset}`);
  console.log(`  Contract:        ${contractExplorerUrl()}`);
  console.log(`  Registry name:   ${REGISTRY_EXPLORER_CONTRACT_URL} (${REGISTRY_WASM_NAME}@${REGISTRY_VERSION})`);
  console.log(`  Handle reg tx:   ${txExplorerUrlFor(regTx.hash)}`);
  console.log(`  Direct tip tx:   ${txExplorerUrlFor(tip1Tx.hash)}`);
  console.log(`  Handle tip tx:   ${txExplorerUrlFor(tip2Tx.hash)}`);
  console.log(`  Creator handle:  ${handle} -> ${creatorAddr}`);
  console.log(`\n${c.dim}Next: npm run demo:dashboard (interactive tips) · npm run demo:verify (provenance) · see docs/SUBMISSION.md for the judge checklist.${c.reset}`);
}

main().catch((err) => {
  console.error(`\n${c.bold}${c.red}DEMO FAILED:${c.reset} ${err?.stack || err}`);
  process.exit(1);
});
