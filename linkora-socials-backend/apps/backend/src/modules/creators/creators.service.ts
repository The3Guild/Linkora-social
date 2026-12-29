import { Injectable, Logger } from '@nestjs/common';
import { StellarService } from '../stellar/stellar.service';
import {
  Contract,
  Address,
  rpc,
  scValToNative,
  xdr,
  TransactionBuilder,
  Networks,
  Keypair,
  Account,
} from '@stellar/stellar-sdk';

export interface CreatorStats {
  address: string;
  handle: string | null;
  /** Net XLM earned after protocol fee, in stroops */
  earnedStroops: string;
  /** Net XLM earned, human-readable */
  earnedXlm: string;
  tipCount: number;
  contractId: string;
  network: string;
  explorerUrl: string;
  registryUrl: string;
  /** ISO timestamp of this query */
  queriedAt: string;
}

/**
 * Queries the deployed Linkora Social Soroban contract for creator tip stats.
 * Used by the x402-protected `/api/creators/:address/stats` endpoint — agents
 * pay a small XLM fee per request via the HTTP 402 protocol before this
 * service returns the data.
 */
@Injectable()
export class CreatorsService {
  private readonly logger = new Logger(CreatorsService.name);

  constructor(private readonly stellarService: StellarService) {}

  async getCreatorStats(address: string): Promise<CreatorStats> {
    const contractId = this.stellarService.getLinkoraContractId();
    const tokenContractId = this.stellarService.getTipTokenContractId();
    const network = this.stellarService.getNetwork();

    const rpcUrl =
      process.env.SOROBAN_RPC_URL ||
      (network === 'public'
        ? 'https://soroban.stellar.org'
        : 'https://soroban-testnet.stellar.org');

    const server = new rpc.Server(rpcUrl, { timeout: 20000 });
    const contract = new Contract(contractId);
    const addressScVal = new Address(address).toScVal();
    const tokenScVal = new Address(tokenContractId).toScVal();

    // Run all three read-only simulations in parallel — no signing needed.
    const [earnedResult, tipCountResult, handleResult] = await Promise.allSettled([
      this.simulateView(server, contract, 'creator_earned', [addressScVal, tokenScVal]),
      this.simulateView(server, contract, 'creator_tip_count', [addressScVal]),
      this.simulateView(server, contract, 'handle_of', [addressScVal]),
    ]);

    const earnedStroopsRaw =
      earnedResult.status === 'fulfilled' ? earnedResult.value : '0';
    const tipCount =
      tipCountResult.status === 'fulfilled' ? Number(tipCountResult.value) : 0;
    const handle =
      handleResult.status === 'fulfilled' &&
      handleResult.value !== null &&
      handleResult.value !== undefined
        ? String(handleResult.value)
        : null;

    const earnedStroops = String(earnedStroopsRaw ?? '0');
    const earnedXlm = (Number(BigInt(earnedStroops || '0')) / 10_000_000).toFixed(7);

    this.logger.log(
      `Creator stats for ${address}: earned=${earnedXlm} XLM, tips=${tipCount}, handle=${handle ?? 'none'}`,
    );

    const explorerBase =
      network === 'public'
        ? 'https://stellar.expert/explorer/public'
        : 'https://stellar.expert/explorer/testnet';
    const registryBase =
      network === 'public' ? 'https://rgstry.xyz' : 'https://testnet.rgstry.xyz';

    return {
      address,
      handle,
      earnedStroops,
      earnedXlm,
      tipCount,
      contractId,
      network,
      explorerUrl: `${explorerBase}/account/${address}`,
      registryUrl: `${registryBase}/contracts/unverified/linkora-social`,
      queriedAt: new Date().toISOString(),
    };
  }

  /**
   * Run a read-only Soroban contract call via simulateTransaction.
   * Uses a random dummy keypair as the source account — Soroban RPC does not
   * validate the source account for read-only simulations.
   */
  private async simulateView(
    server: rpc.Server,
    contract: Contract,
    method: string,
    args: xdr.ScVal[],
  ): Promise<unknown> {
    const passphrase =
      this.stellarService.getNetwork() === 'public'
        ? Networks.PUBLIC
        : Networks.TESTNET;

    const dummyKp = Keypair.random();
    const dummyAccount = new Account(dummyKp.publicKey(), '0');

    const tx = new TransactionBuilder(dummyAccount, {
      fee: '100',
      networkPassphrase: passphrase,
    })
      .addOperation(contract.call(method, ...args))
      .setTimeout(30)
      .build();

    const sim = await server.simulateTransaction(tx);
    if (rpc.Api.isSimulationError(sim)) {
      throw new Error(`Simulation error for ${method}: ${sim.error}`);
    }

    const result = (sim as rpc.Api.SimulateTransactionSuccessResponse).result;
    if (!result) return null;
    return scValToNative(result.retval);
  }
}
