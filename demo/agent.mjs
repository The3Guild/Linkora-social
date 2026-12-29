#!/usr/bin/env node
/**
 * demo/agent.mjs — x402 Agent Payments Demo
 *
 * Demonstrates an AI agent autonomously querying the Linkora Social creator
 * stats API using the x402 HTTP payment protocol on Stellar.
 *
 * What it shows:
 *   1. Agent discovers that GET /api/creators/:address/stats requires payment
 *      by receiving an HTTP 402 response with a payment challenge.
 *   2. Agent creates an ephemeral Stellar keypair, funds it via Friendbot.
 *   3. Agent constructs a Soroban SAC transfer() auth entry (XLM payment).
 *   4. Agent signs the auth entry and retries with X-Payment-Signature header.
 *   5. Backend verifies the payment and returns live on-chain creator stats.
 *   6. Agent prints: earned XLM, tip count, registered handle.
 *
 * Usage (backend must be running on localhost:3000):
 *   npm run demo:agent
 *   BACKEND_URL=http://localhost:3000 npm run demo:agent
 *
 * No wallet extension, MongoDB, or secrets needed.
 * The agent keypair is generated in memory, funded by Friendbot, then discarded.
 */

import * as StellarSdk from '@stellar/stellar-sdk';
import { ensureIpv4First, withRetry, fundWithFriendbot } from './chain.mjs';
import {
  NATIVE_XLM_SAC,
  CONTRACT_ID,
  REFERENCE_CREATOR_ADDRESS,
  txExplorerUrl,
  accountExplorerUrl,
  stroopsToXlm,
} from './config.mjs';

ensureIpv4First();

const BACKEND_URL = process.env.BACKEND_URL || 'http://localhost:3000';
const CREATOR_ADDRESS =
  process.env.DEMO_CREATOR_ADDRESS || REFERENCE_CREATOR_ADDRESS;

const green  = (s) => `\x1b[32m${s}\x1b[0m`;
const bold   = (s) => `\x1b[1m${s}\x1b[0m`;
const yellow = (s) => `\x1b[33m${s}\x1b[0m`;
const cyan   = (s) => `\x1b[36m${s}\x1b[0m`;
const dim    = (s) => `\x1b[2m${s}\x1b[0m`;

const check = (label, detail = '') =>
  console.log(`  ${green('✓')} ${label}${detail ? '  ' + dim(detail) : ''}`);

const step = (n, label) => console.log(`\n${bold(`[${n}]`)} ${label}`);

// ── 1. Discover ─────────────────────────────────────────────────────────────
async function discoverEndpoint() {
  step(1, 'Discover x402-protected creator stats endpoint');

  const res = await withRetry(
    () => fetch(`${BACKEND_URL}/api/creators/x402/info`),
    { label: 'GET /api/creators/x402/info' },
  );

  if (!res.ok) {
    throw new Error(
      `Backend not reachable at ${BACKEND_URL}.\n` +
      `  Start it first:\n` +
      `    cd linkora-socials-backend/apps/backend\n` +
      `    cp .env.example .env  # set MONGODB_URI, JWT_SECRET, ENCRYPTION_KEY\n` +
      `    corepack pnpm start:dev`,
    );
  }

  const info = await res.json();
  check('Backend reachable', BACKEND_URL);
  check('x402 endpoint discovered', info.paidEndpoint);
  console.log(`     ${dim('Amount:')}      ${info.paymentRequired?.amountXlm} XLM`);
  console.log(`     ${dim('Pay to:')}      ${info.paymentRequired?.payTo?.slice(0, 16)}…`);
  console.log(`     ${dim('Facilitator:')} ${info.paymentRequired?.facilitator}`);
  console.log(`     ${dim('Demo mode:')}   ${info.demoMode ? yellow('true (no on-chain settlement)') : green('false')}`);
  return info;
}

// ── 2. Probe without payment → expect 402 ───────────────────────────────────
async function probe402() {
  step(2, `Probe stats endpoint without payment (expect HTTP 402)`);

  const res = await withRetry(
    () => fetch(`${BACKEND_URL}/api/creators/${CREATOR_ADDRESS}/stats`),
    { label: 'unauthenticated probe' },
  );

  if (res.status !== 402) {
    console.warn(yellow(`  ⚠ Expected 402, got ${res.status}. Continuing.`));
    return null;
  }

  const body = await res.json();
  check('HTTP 402 Payment Required received', `status=402`);
  check('Payment challenge decoded', `scheme=${body.paymentRequired?.scheme}`);
  console.log(`     ${dim('Amount:')} ${body.paymentRequired?.amountXlm} XLM (${body.paymentRequired?.amountStroops} stroops)`);
  return body;
}

// ── 3. Fund an ephemeral agent keypair ───────────────────────────────────────
async function fundAgent() {
  step(3, 'Create ephemeral agent keypair and fund via Friendbot');

  const kp = StellarSdk.Keypair.random();
  console.log(`     ${dim('Agent address:')} ${kp.publicKey()}`);
  console.log(`     ${dim('Explorer:')}      ${accountExplorerUrl(kp.publicKey())}`);

  process.stdout.write(`     Funding via Friendbot…`);
  const hash = await fundWithFriendbot(kp.publicKey());
  console.log(` ${green('done')}`);
  check('Agent keypair funded', `hash=${hash.slice(0, 16)}…`);
  console.log(`     ${dim('Explorer:')} ${txExplorerUrl(hash)}`);
  return kp;
}

// ── 4. Build and sign Soroban SAC auth entry ─────────────────────────────────
async function buildPaymentSignature(agentKp, paymentRequired) {
  step(4, 'Build and sign Soroban SAC transfer() auth entry');

  const priceStroops = BigInt(paymentRequired?.amountStroops ?? '10000');
  const payTo = paymentRequired?.payTo ?? 'GBPONAGI55WMCMZFU2XIAY6IOV72G4BA2YYHWVJL7BEJKFG6SMEYOUEC';
  const tokenAddr = paymentRequired?.paymentToken ?? NATIVE_XLM_SAC;
  const passphrase = StellarSdk.Networks.TESTNET;
  const rpcUrl = process.env.SOROBAN_RPC_URL || 'https://soroban-testnet.stellar.org';

  const server = new StellarSdk.rpc.Server(rpcUrl, { timeout: 20000 });
  const agentAccount = await withRetry(
    () => server.getAccount(agentKp.publicKey()),
    { label: 'getAccount' },
  );

  const tokenContract = new StellarSdk.Contract(tokenAddr);
  const tx = new StellarSdk.TransactionBuilder(agentAccount, {
    fee: '100000',
    networkPassphrase: passphrase,
  })
    .addOperation(
      tokenContract.call(
        'transfer',
        new StellarSdk.Address(agentKp.publicKey()).toScVal(),
        new StellarSdk.Address(payTo).toScVal(),
        StellarSdk.nativeToScVal(priceStroops, { type: 'i128' }),
      ),
    )
    .setTimeout(30)
    .build();

  const sim = await withRetry(
    () => server.simulateTransaction(tx),
    { label: 'simulateTransaction' },
  );

  if (StellarSdk.rpc.Api.isSimulationError(sim)) {
    throw new Error(`Simulation failed: ${sim.error}`);
  }

  // Assemble + sign so the auth entry carries the agent's signature.
  // NOTE: assembleTransaction (SDK 17) returns a TransactionBuilder — must call
  // .build() to get the Transaction before signing or extracting XDR.
  const signedTx = StellarSdk.rpc.assembleTransaction(tx, sim).build();
  signedTx.sign(agentKp);

  // Extract the first auth entry XDR — that's what x402 sends in the header.
  const ops = signedTx.toEnvelope().value().tx().operations();
  const authEntries = ops[0]?.body()?.invokeHostFunctionOp()?.auth() ?? [];
  const authXdr = authEntries.length > 0
    ? authEntries[0].toXDR('base64')
    : signedTx.toEnvelope().toXDR('base64');

  check('SAC transfer() auth entry built', `token=${tokenAddr.slice(0, 12)}…`);
  check(`Signed with agent keypair`, `amount=${stroopsToXlm(priceStroops.toString())} XLM → ${payTo.slice(0, 12)}…`);
  console.log(`     ${dim('Auth XDR (first 48):')} ${authXdr.slice(0, 48)}…`);
  return authXdr;
}

// ── 5. Retry with payment header ─────────────────────────────────────────────
async function queryWithPayment(paymentSignature) {
  step(5, 'Retry stats request with X-Payment-Signature header');

  const res = await withRetry(
    () => fetch(`${BACKEND_URL}/api/creators/${CREATOR_ADDRESS}/stats`, {
      headers: { 'X-Payment-Signature': paymentSignature },
    }),
    { label: 'authenticated creator stats query' },
  );

  if (res.status === 402) {
    const body = await res.json();
    throw new Error(`Still 402 after payment: ${JSON.stringify(body?.paymentRequired)}`);
  }
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}: ${await res.text()}`);
  }

  const stats = await res.json();
  check(`HTTP ${res.status} OK — backend accepted payment`);
  return stats;
}

// ── 6. Display stats ──────────────────────────────────────────────────────────
function displayStats(stats) {
  step(6, 'On-chain creator stats returned by Linkora Social Soroban contract');
  console.log('');
  console.log(bold('  Creator Stats (live from Soroban):'));
  console.log(`  ${dim('Address:')}     ${stats.address}`);
  console.log(`  ${dim('Handle:')}      ${stats.handle ? cyan('@' + stats.handle) : dim('(none registered)')}`);
  console.log(`  ${dim('Earned XLM:')}  ${green(stats.earnedXlm + ' XLM')} net (after 0.5% protocol fee)`);
  console.log(`  ${dim('Tip count:')}   ${stats.tipCount}`);
  console.log(`  ${dim('Contract:')}    ${stats.contractId}`);
  console.log(`  ${dim('Network:')}     ${stats.network}`);
  console.log(`  ${dim('Explorer:')}    ${stats.explorerUrl}`);
  console.log(`  ${dim('Queried at:')}  ${stats.queriedAt}`);
  console.log('');
  check('Agent paid for and received live creator stats via x402');
  check('Payment constructed as Soroban SAC transfer() auth entry');
  check('Stats read directly from Linkora Social Soroban contract', `contractId=${stats.contractId?.slice(0, 16)}…`);
}

// ── Main ──────────────────────────────────────────────────────────────────────
async function main() {
  console.log('');
  console.log(bold('  Linkora Social — x402 Agent Payments Demo'));
  console.log(bold('  =========================================='));
  console.log(dim('  An AI agent autonomously pays micropayments (x402 / Stellar) to'));
  console.log(dim('  query live creator stats from the Linkora Social Soroban contract.'));
  console.log('');
  console.log(dim(`  Backend:  ${BACKEND_URL}`));
  console.log(dim(`  Creator:  ${CREATOR_ADDRESS}`));
  console.log(dim(`  Contract: ${CONTRACT_ID}`));
  console.log('');

  try {
    const info     = await discoverEndpoint();
    const challenge = await probe402();
    const agentKp  = await fundAgent();

    const paymentRequired = challenge?.paymentRequired ?? info.paymentRequired;
    let paymentSig;
    try {
      paymentSig = await buildPaymentSignature(agentKp, paymentRequired);
    } catch (err) {
      // Soroban RPC may be unavailable; fall back to a demo token that
      // the demo-mode backend (X402_DEMO_MODE=true) accepts.
      console.warn(yellow(`\n  ⚠ Auth entry build failed (${err.message})`));
      console.warn(yellow(`    Falling back to demo token (accepted by X402_DEMO_MODE=true backend).`));
      paymentSig = Buffer.from(`demo:${agentKp.publicKey()}:${Date.now()}`).toString('base64');
    }

    const stats = await queryWithPayment(paymentSig);
    displayStats(stats);

    console.log(bold(`  ${green('✓')} x402 agent demo complete!\n`));
    console.log(dim('  Production next steps:'));
    console.log(dim('    Set X402_DEMO_MODE=false and configure X402_PAY_TO_ADDRESS,'));
    console.log(dim('    X402_FACILITATOR_URL for real on-chain settlement.'));
    console.log(dim('    See: https://developers.stellar.org/docs/build/agentic-payments/x402'));
    console.log('');
  } catch (err) {
    console.error(`\n  \x1b[31m✗\x1b[0m Demo failed: ${err.message}`);
    process.exit(1);
  }
}

main();
