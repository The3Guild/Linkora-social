import { Injectable, Logger } from '@nestjs/common';
import {
  Keypair,
  Horizon,
  TransactionBuilder,
  Operation,
  Asset,
  Memo,
  Networks,
  StrKey,
  Contract,
  Address,
  nativeToScVal,
  rpc,
} from '@stellar/stellar-sdk';
import * as crypto from 'crypto';

export interface StellarAssetBalance {
  code: string;
  issuer: string | null;
  balance: number;
}

@Injectable()
export class StellarService {
  private readonly logger = new Logger(StellarService.name);
  private readonly server: Horizon.Server;
  private readonly network: 'public' | 'testnet';
  private readonly networkPassphrase: string;
  private readonly ENCRYPTION_KEY: Buffer;

  constructor() {
    this.network =
      process.env.STELLAR_NETWORK === 'public' ||
      process.env.STELLAR_NETWORK === 'mainnet'
        ? 'public'
        : 'testnet';
    const horizonUrl =
      process.env.STELLAR_HORIZON_URL ||
      (this.network === 'public'
        ? 'https://horizon.stellar.org'
        : 'https://horizon-testnet.stellar.org');
    this.networkPassphrase =
      this.network === 'public' ? Networks.PUBLIC : Networks.TESTNET;
    this.server = new Horizon.Server(horizonUrl);

    const encryptionKey =
      process.env.ENCRYPTION_KEY ||
      '0000000000000000000000000000000000000000000000000000000000000000';
    this.ENCRYPTION_KEY = Buffer.from(encryptionKey, 'hex');

    this.logger.log(`Connected to Stellar ${this.network} via ${horizonUrl}`);
  }

  getServer(): Horizon.Server {
    return this.server;
  }

  getNetwork(): 'public' | 'testnet' {
    return this.network;
  }

  getNetworkPassphrase(): string {
    return this.networkPassphrase;
  }

  isPublicAddress(value: string): boolean {
    return (
      StrKey.isValidEd25519PublicKey(value) ||
      StrKey.isValidMed25519PublicKey(value)
    );
  }

  /**
   * Returns the backend hot keypair used as the fee payer for internal
   * transfers (daily airdrops, mini-app payouts, etc.). Reads from
   * BACKEND_SECRET env var or falls back to a deterministic keypair derived
   * from ENCRYPTION_KEY.
   */
  getBackendKeypair(): Keypair {
    const secret = process.env.BACKEND_SECRET;
    if (secret && StrKey.isValidEd25519SecretSeed(secret)) {
      return Keypair.fromSecret(secret);
    }
    return Keypair.fromRawEd25519Seed(this.ENCRYPTION_KEY.slice(0, 32));
  }

  /**
   * Generate a new Stellar keypair; private key is encrypted before storage.
   */
  generateWallet(): { publicKey: string; encryptedPrivateKey: string } {
    const keypair = Keypair.random();
    const publicKey = keypair.publicKey();
    const encryptedPrivateKey = this.encrypt(keypair.secret());

    this.logger.log(`Generated new Stellar wallet: ${publicKey}`);
    return { publicKey, encryptedPrivateKey };
  }

  /**
   * Get native (XLM) balance plus any issuer-issued asset balances.
   */
  async getBalance(address: string) {
    try {
      const account = await this.server.loadAccount(address);

      let native = 0;
      const assets: StellarAssetBalance[] = [];
      for (const b of account.balances) {
        if (b.asset_type === 'native') {
          native = parseFloat(b.balance);
        } else if (
          b.asset_type === 'credit_alphanum4' ||
          b.asset_type === 'credit_alphanum12'
        ) {
          assets.push({
            code: b.asset_code,
            issuer: b.asset_issuer || null,
            balance: parseFloat(b.balance),
          });
        }
      }

      return {
        walletAddress: address,
        balance: native,
        balanceStroops: Math.round(native * 1e7),
        assets,
      };
    } catch (error) {
      this.logger.error(
        `Failed to get balance for ${address}: ${error.message}`,
      );
      throw new Error(`Failed to get balance: ${error.message}`);
    }
  }

  /**
   * Send XLM (strict payment) from a stored, encrypted keypair.
   */
  async sendTransaction(
    fromAddress: string,
    fromEncryptedSecret: string,
    toAddress: string,
    amount: number,
    memo?: string,
  ): Promise<string> {
    try {
      if (!this.isPublicAddress(toAddress)) {
        throw new Error('Invalid recipient address');
      }

      const secret = this.decrypt(fromEncryptedSecret);
      const sourceKeypair = Keypair.fromSecret(secret);
      if (sourceKeypair.publicKey() !== fromAddress) {
        throw new Error('Wallet key mismatch with stored address');
      }

      const sourceAccount = await this.server.loadAccount(fromAddress);

      // Check balance before attempting payment
      const balance = await this.getBalance(fromAddress);
      if (balance.balance < amount) {
        throw new Error('Insufficient balance');
      }

      const txBuilder = new TransactionBuilder(sourceAccount, {
        fee: (await this.server.fetchBaseFee()).toString(),
        networkPassphrase: this.networkPassphrase,
      }).addOperation(
        Operation.payment({
          destination: toAddress,
          asset: Asset.native(),
          amount: amount.toFixed(7),
        }),
      );

      const trimmedMemo = memo ? memo.slice(0, 28) : undefined;
      if (trimmedMemo) {
        txBuilder.addMemo(Memo.text(trimmedMemo));
      }

      const transaction = txBuilder.setTimeout(60).build();
      transaction.sign(sourceKeypair);

      const result = await this.server.submitTransaction(transaction);
      this.logger.log(`Transaction submitted: ${result.hash}`);
      return result.hash;
    } catch (error) {
      this.logger.error(`Transaction failed: ${error.message}`);
      throw new Error(`Transaction failed: ${error.message}`);
    }
  }

  /**
   * Get payment history for an account from Horizon.
   */
  async getTransactions(address: string, limit = 20) {
    try {
      const records = await this.server
        .payments()
        .forAccount(address)
        .limit(limit)
        .order('desc')
        .call();

      return records.records.map((payment: any) => ({
        signature: payment.transaction_hash,
        type: payment.to === address ? 'receive' : 'send',
        amount: parseFloat(payment.amount || '0'),
        fromAddress: payment.from || payment.source_account,
        toAddress: payment.to,
        status: payment.transaction_successful ? 'confirmed' : 'failed',
        blockTime: payment.created_at
          ? new Date(payment.created_at).toISOString()
          : null,
        fee: 0.0001, // base fee per operation; charged in XLM
      }));
    } catch (error) {
      this.logger.error(
        `Failed to get transaction history for ${address}: ${error.message}`,
      );
      throw new Error(`Failed to get history: ${error.message}`);
    }
  }

  /**
   * Get a single transaction and its payments.
   */
  async getTransactionDetails(signature: string) {
    try {
      const tx = await this.server.transactions().transaction(signature).call();
      const paymentResult = await this.server
        .payments()
        .forTransaction(signature)
        .call();

      return {
        signature: tx.hash,
        successful: tx.successful,
        sourceAccount: tx.source_account,
        ledger: tx.ledger,
        createdAt: tx.created_at,
        fee: parseFloat(String(tx.fee_charged ?? 0)) / 1e7,
        memo: tx.memo,
        payments: paymentResult.records.map((payment: any) => ({
          type: payment.type,
          from: payment.from || payment.source_account,
          to: payment.to,
          amount: parseFloat(payment.amount || '0'),
          assetType: payment.asset_type,
          assetCode: payment.asset_code || null,
          assetIssuer: payment.asset_issuer || null,
        })),
      };
    } catch (error) {
      this.logger.error(`Failed to get transaction: ${error.message}`);
      throw new Error(`Failed to get transaction: ${error.message}`);
    }
  }

  /**
   * Deployed Linkora Social Soroban contract ID (v2 — atomic token-transfer tipping).
   * Stellar Registry: unverified/linkora-social (Wasm v0.1.0).
   */
  getLinkoraContractId(): string {
    return (
      process.env.LINKORA_SOCIAL_CONTRACT_ID ||
      'CBLY4CTFEXNRDZQRJ67WMCXEP36SVD73T6L6FGWYBXQ5HWX5POSPDTWU'
    );
  }

  /**
   * Token contract used for tips. Defaults to native XLM's Stellar Asset Contract
   * (SAC) for the active network, so no trustline is required. Set
   * LINKORA_TIP_TOKEN_CONTRACT to tip in another SEP-41/SAC token instead.
   */
  getTipTokenContractId(): string {
    return (
      process.env.LINKORA_TIP_TOKEN_CONTRACT ||
      Asset.native().contractId(this.networkPassphrase)
    );
  }

  /**
   * Execute an atomic social tip on the Linkora Social Soroban contract (v2).
   *
   * A single `tip(from, to, token, post_id, amount, message)` invocation transfers
   * `amount` stroops of `token` from tipper to creator, routes the protocol fee
   * (fee_bps) to the treasury, writes an immutable on-chain tip receipt, and emits
   * a `tip` event. Because value moves INSIDE this transaction, callers must NOT
   * also send a separate Horizon payment (that would double-pay the creator).
   *
   * Returns the Soroban transaction hash on success, or `null` when disabled via
   * LINKORA_SOROBAN_TIPS_DISABLED=true. Throws on simulation/submission failure so
   * the caller can explicitly fall back to a Horizon payment.
   */
  async recordTipOnChain(params: {
    fromAddress: string;
    fromEncryptedSecret: string;
    toAddress: string;
    postId: string;
    amount: number;
    message?: string;
  }): Promise<string | null> {
    if (process.env.LINKORA_SOROBAN_TIPS_DISABLED === 'true') {
      this.logger.warn('Soroban tips disabled via LINKORA_SOROBAN_TIPS_DISABLED');
      return null;
    }

    const contractId = this.getLinkoraContractId();
    const tokenContractId = this.getTipTokenContractId();

    const rpcUrl =
      process.env.SOROBAN_RPC_URL ||
      (this.network === 'public'
        ? 'https://soroban.stellar.org'
        : 'https://soroban-testnet.stellar.org');

    const secret = this.decrypt(params.fromEncryptedSecret);
    const sourceKeypair = Keypair.fromSecret(secret);
    if (sourceKeypair.publicKey() !== params.fromAddress) {
      throw new Error('Wallet key mismatch with stored address');
    }

    const amountInt = BigInt(Math.round(params.amount * 10_000_000));
    if (amountInt <= 0n) {
      throw new Error('Tip amount must be positive');
    }

    // Contract constraints: 1..=128 chars for post_id, <= 280 chars for message.
    const postIdStr = (params.postId || 'post').slice(0, 128);
    const messageStr = (params.message || '').slice(0, 280);

    const server = new rpc.Server(rpcUrl, { timeout: 30000 });
    // Read-only RPC calls are safe to retry on transient socket/DNS errors.
    const sourceAccount = await this.retryRpc(
      () => server.getAccount(params.fromAddress),
      'getAccount',
    );
    const contract = new Contract(contractId);

    const tx = new TransactionBuilder(sourceAccount, {
      fee: '1000000',
      networkPassphrase: this.networkPassphrase,
    })
      .addOperation(
        contract.call(
          'tip',
          new Address(params.fromAddress).toScVal(),
          new Address(params.toAddress).toScVal(),
          new Address(tokenContractId).toScVal(),
          nativeToScVal(postIdStr, { type: 'string' }),
          nativeToScVal(amountInt, { type: 'i128' }),
          nativeToScVal(messageStr, { type: 'string' }),
        ),
      )
      .setTimeout(60)
      .build();

    const prepared = await this.retryRpc(
      () => server.prepareTransaction(tx),
      'prepareTransaction',
    );
    prepared.sign(sourceKeypair);

    // Compute hash locally before submitting so we can always look up the exact tx
    // on-chain even if sendTransaction response parsing fails.
    const expectedHash = prepared.hash().toString('hex');

    try {
      const send = await server.sendTransaction(prepared);
      if (send.status === 'ERROR') {
        // sendTransaction ERROR = transaction was NOT included in a ledger.
        // Soroban transactions are atomic — nothing moved — safe for caller to fall back.
        throw new Error(
          `Soroban send rejected (not included): ${JSON.stringify(send.errorResult)}`,
        );
      }
    } catch (err: any) {
      if (/Soroban send rejected/.test(err?.message || '')) {
        throw err;
      }
      // Ambiguous transport/parse error after submission attempt: verify on-chain
      // before ever allowing a Horizon fallback payment (prevents double payment).
      this.logger.warn(
        `sendTransaction response ambiguous for ${expectedHash}: ${err?.message || err}. Checking chain...`,
      );
      const status = await this.getConfirmedSorobanTxStatus(expectedHash, rpcUrl);
      if (status === 'success') {
        return expectedHash;
      }
      const e: any = new Error(
        `Soroban tip submission uncertain for ${expectedHash} (status=${status}): ${err?.message || err}`,
      );
      e.sorobanTxHash = expectedHash;
      throw e;
    }

    // Poll for completion via raw JSON-RPC getTransaction (plain JSON `status` string).
    // Note: we intentionally avoid sdk.rpc.Server.getTransaction here because
    // stellar-sdk 13's TransactionMeta XDR parser throws `Bad union switch: 4` on
    // post-Protocol-23 ledgers even for SUCCESSFUL transactions.
    const started = Date.now();
    for (let attempt = 0; attempt < 30; attempt++) {
      const status = await this.getConfirmedSorobanTxStatus(expectedHash, rpcUrl);
      if (status === 'success') {
        this.logger.log(
          `Atomic Soroban tip settled: ${expectedHash} (contract ${contractId}, token ${tokenContractId})`,
        );
        return expectedHash;
      }
      if (status === 'failed') {
        // Soroban failure rolls back atomically — no tokens moved on-chain.
        const e: any = new Error(`Soroban tip tx ${expectedHash} failed on-chain`);
        e.sorobanTxHash = expectedHash;
        e.sorobanTxFailed = true;
        throw e;
      }
      if (Date.now() - started > 60000) break;
      await new Promise((r) => setTimeout(r, 1500));
    }

    // Timed out without a definitive result: signal caller NOT to blindly double-pay.
    const e: any = new Error(`Soroban tip tx ${expectedHash} confirmation timed out`);
    e.sorobanTxHash = expectedHash;
    throw e;
  }

  /**
   * Confirm a Soroban transaction's outcome without parsing TransactionMeta XDR
   * (compatible with stellar-sdk 13 on modern Stellar protocols). Checks raw Soroban
   * RPC `getTransaction.status` first, then falls back to Horizon `successful`.
   */
  /**
   * Retry read-only RPC calls on transient network errors (socket resets, DNS, timeouts).
   * Never use this around `sendTransaction` — use on-chain confirmation instead.
   */
  private async retryRpc<T>(fn: () => Promise<T>, label: string, retries = 4): Promise<T> {
    let lastErr: any;
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        return await fn();
      } catch (err: any) {
        lastErr = err;
        const msg = String(err?.message || err);
        const transient =
          /ETIMEDOUT|ECONNRESET|ECONNREFUSED|EAI_AGAIN|ENOTFOUND|socket hang up|timeout|network error|AggregateError|502|503|504|429/i.test(
            msg,
          ) || err?.isAxiosError === true && !err?.response;
        if (!transient || attempt === retries) break;
        await new Promise((r) => setTimeout(r, 600 * Math.pow(1.8, attempt)));
      }
    }
    throw new Error(`${label} failed after retries: ${lastErr?.message || lastErr}`);
  }

  async getConfirmedSorobanTxStatus(
    txHash: string,
    rpcUrl?: string,
  ): Promise<'success' | 'failed' | 'not_found'> {
    const url =
      rpcUrl ||
      process.env.SOROBAN_RPC_URL ||
      (this.network === 'public'
        ? 'https://soroban.stellar.org'
        : 'https://soroban-testnet.stellar.org');

    for (let i = 0; i < 3; i++) {
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            method: 'getTransaction',
            params: { hash: txHash },
          }),
          signal: AbortSignal.timeout(15000),
        });
        if (res.ok) {
          const json: any = await res.json();
          const st = json?.result?.status;
          if (st === 'SUCCESS') return 'success';
          if (st === 'FAILED') return 'failed';
          break; // Definitive NOT_FOUND response — no point retrying RPC.
        }
      } catch (err: any) {
        this.logger.warn(
          `Raw RPC getTransaction attempt ${i + 1} failed: ${err?.message || err}`,
        );
        await new Promise((r) => setTimeout(r, 800));
      }
    }

    try {
      const tx = await this.server.transactions().transaction(txHash).call();
      if (tx) return tx.successful ? 'success' : 'failed';
    } catch {
      // Not found on Horizon yet (Horizon may lag Soroban RPC by a couple of ledgers).
    }
    return 'not_found';
  }

  /**
   * Verify a transaction exists on-chain.
   */
  async verifyTransaction(signature: string): Promise<boolean> {
    try {
      await this.server.transactions().transaction(signature);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Request a testnet airdrop via the Stellar Friendbot (testnet only).
   */
  async requestAirdrop(address: string): Promise<string> {
    if (this.network === 'public') {
      throw new Error('Airdrops are not available on the public network');
    }

    const friendbotUrl =
      process.env.STELLAR_FRIENDBOT_URL || 'https://friendbot.stellar.org';
    const response = await fetch(
      `${friendbotUrl}?addr=${encodeURIComponent(address)}`,
    );
    const data = await response.json();

    if (data.hash) {
      this.logger.log(`Airdrop successful: ${data.hash}`);
      return data.hash;
    }

    throw new Error(data.detail || data.title || 'Airdrop failed');
  }

  /**
   * Encrypt a Stellar secret key using AES-256-CBC.
   */
  private encrypt(text: string): string {
    const iv = crypto.randomBytes(16);
    const cipher = crypto.createCipheriv(
      'aes-256-cbc',
      this.ENCRYPTION_KEY,
      iv,
    );

    let encrypted = cipher.update(text, 'utf8', 'hex');
    encrypted += cipher.final('hex');

    return iv.toString('hex') + ':' + encrypted;
  }

  /**
   * Decrypt a Stellar secret key.
   */
  private decrypt(text: string): string {
    const parts = text.split(':');
    const iv = Buffer.from(parts[0], 'hex');
    const encryptedText = parts[1];

    const decipher = crypto.createDecipheriv(
      'aes-256-cbc',
      this.ENCRYPTION_KEY,
      iv,
    );

    let decrypted = decipher.update(encryptedText, 'hex', 'utf8');
    decrypted += decipher.final('utf8');

    return decrypted;
  }
}
