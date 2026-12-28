#!/usr/bin/env node
/**
 * End-to-end verification of the BACKEND's own Soroban integration code
 * (`StellarService.recordTipOnChain` in apps/backend/src/modules/stellar/stellar.service.ts).
 *
 * It loads the compiled NestJS service from `dist/` directly in Node (no MongoDB,
 * no SMTP, no HTTP server required) with an ephemeral in-memory ENCRYPTION_KEY:
 *   1. Generates a backend-style custodial wallet via `svc.generateWallet()`.
 *   2. Funds it with Stellar Friendbot (testnet XLM).
 *   3. Calls `svc.recordTipOnChain(...)` (the exact method `tipPost` calls first).
 *   4. Asserts the returned tx hash is a successful Soroban `tip()` transaction by
 *      checking `get_tip`, `creator_earned`, and XLM SAC balances on-chain.
 *
 * Prerequisites:
 *   cd linkora-socials-backend/apps/backend && pnpm install && pnpm build
 *
 * Usage:
 *   npm run verify:backend   (from demo/, or `pnpm verify:backend` from repo root)
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import {
  ensureIpv4First,
  createServer,
  readContract,
  fundWithFriendbot,
  getSacBalance,
  addressToScVal,
  nativeToScValString,
} from './chain.mjs';
import {
  CONTRACT_ID,
  NATIVE_XLM_SAC,
  REFERENCE_HANDLE,
  stroopsToXlm,
  txExplorerUrl,
} from './config.mjs';

ensureIpv4First();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const backendDir = path.resolve(__dirname, '..', 'linkora-socials-backend', 'apps', 'backend');
const compiledService = path.join(backendDir, 'dist', 'src', 'modules', 'stellar', 'stellar.service.js');

async function main() {
  if (!fs.existsSync(compiledService)) {
    console.error(`Compiled StellarService not found at:\n  ${compiledService}\n`);
    console.error('Build the backend first:');
    console.error('  cd linkora-socials-backend/apps/backend && pnpm install && pnpm build');
    process.exit(1);
  }

  // Ephemeral encryption key in memory ONLY — never written to disk or logged.
  process.env.ENCRYPTION_KEY = crypto.randomBytes(32).toString('hex');
  process.env.STELLAR_NETWORK = 'testnet';
  delete process.env.LINKORA_SOCIAL_CONTRACT_ID;
  delete process.env.LINKORA_TIP_TOKEN_CONTRACT;
  delete process.env.LINKORA_SOROBAN_TIPS_DISABLED;

  const require = createRequire(import.meta.url);
  const { StellarService } = require(compiledService);

  console.log('Backend StellarService.recordTipOnChain — Live Verification (Stellar testnet)\n');
  const svc = new StellarService();

  const contractId = svc.getLinkoraContractId();
  const tokenId = svc.getTipTokenContractId();
  console.log('Backend default contractId:', contractId);
  console.log('Backend default token SAC: ', tokenId);
  assert.equal(contractId, CONTRACT_ID, 'Backend default contract ID must be v2 contract');
  assert.equal(tokenId, NATIVE_XLM_SAC, 'Backend default token must be native XLM SAC');

  const wallet = svc.generateWallet();
  const recipientHandle = process.env.TIP_HANDLE || REFERENCE_HANDLE;
  const server = createServer();
  const recipient = await readContract(server, 'resolve_handle', [nativeToScValString(recipientHandle)]);
  assert.ok(recipient, `Handle ${recipientHandle} must exist`);

  console.log('\nFunding fresh backend-generated tipper wallet via Friendbot:', wallet.publicKey);
  const fundHash = await fundWithFriendbot(wallet.publicKey);
  if (fundHash) console.log('Friendbot funding tx:', txExplorerUrl(fundHash));

  const tipperBefore = await getSacBalance(server, wallet.publicKey);
  const earnedBefore = BigInt(
    await readContract(server, 'creator_earned', [addressToScVal(recipient), addressToScVal(NATIVE_XLM_SAC)]),
  );

  const amountXlm = 2.5;
  const amountStroops = 25n * 1_000_000n;
  const expectedNet = (amountStroops * (10_000n - 50n)) / 10_000n;
  const postId = `backend-verify-${Date.now().toString(36)}`;
  const message = 'Settled by NestJS StellarService.recordTipOnChain v2';

  console.log(`Calling StellarService.recordTipOnChain(${amountXlm} XLM -> @${recipientHandle})...`);
  const txHash = await svc.recordTipOnChain({
    fromAddress: wallet.publicKey,
    fromEncryptedSecret: wallet.encryptedPrivateKey,
    toAddress: recipient,
    postId,
    amount: amountXlm,
    message,
  });

  assert.ok(txHash, 'recordTipOnChain returned null — Soroban was unexpectedly skipped');
  const rpcTx = await server.getTransaction(txHash);
  assert.equal(rpcTx.status, 'SUCCESS', 'recordTipOnChain tx must succeed on Soroban RPC');

  const tipperAfter = await getSacBalance(server, wallet.publicKey);
  const earnedAfter = BigInt(
    await readContract(server, 'creator_earned', [addressToScVal(recipient), addressToScVal(NATIVE_XLM_SAC)]),
  );

  assert.equal(earnedAfter - earnedBefore, expectedNet, 'creator_earned delta must equal net tip');
  assert.ok(tipperBefore - tipperAfter >= amountStroops, 'Tipper SAC balance must decrease by at least gross tip');

  // Confirm an on-chain TipRecord with our exact postId and message exists — proves it was
  // executed by the Soroban contract, not a classic Horizon payment.
  const count = Number(await readContract(server, 'tip_count'));
  let found = null;
  for (let id = count; id >= Math.max(1, count - 10); id--) {
    const rec = await readContract(server, 'get_tip', [
      // u64
      (await import('@stellar/stellar-sdk')).nativeToScVal(BigInt(id), { type: 'u64' }),
    ]);
    if (rec && rec.post_id === postId) {
      found = { id, ...rec };
      break;
    }
  }
  assert.ok(found, 'TipRecord with our post_id must exist in contract storage');
  assert.equal(found.message, message);
  assert.equal(found.from, wallet.publicKey);
  assert.equal(found.to, recipient);

  console.log('\nALL BACKEND CHECKS PASSED — StellarService settled a real atomic Soroban tip:');
  console.log(`  Tip ID:            #${found.id} (post_id="${found.post_id}")`);
  console.log(`  Tipper net spent:  ${stroopsToXlm(amountStroops)} XLM gross (+ Stellar network fee)`);
  console.log(`  Creator net gain:  +${stroopsToXlm(earnedAfter - earnedBefore)} XLM (creator_earned verified)`);
  console.log(`  Transaction hash:  ${txHash}`);
  console.log(`  Stellar Expert:    ${txExplorerUrl(txHash)}`);
}

main().catch((err) => {
  console.error('\nBACKEND VERIFICATION FAILED:', err?.stack || err);
  process.exit(1);
});
