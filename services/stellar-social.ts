import {
  explorerContractUrl,
  explorerTxUrl,
  registryContractUrl,
  registryWasmUrl,
  LINKORA_SOCIAL_CONTRACT_ID,
} from '@/lib/stellar';

export type TipTxMode = 'soroban' | 'horizon-fallback';

export interface OnchainTipProof {
  postId: string;
  amount: number;
  message?: string;
  /** How the XLM moved: atomic Soroban transfer (v2 default) or Horizon fallback. */
  mode: TipTxMode;
  /** Transaction hash that actually transferred the XLM. */
  settlementTxHash?: string;
  /** Legacy alias for the backend `signature` field. */
  paymentTxHash?: string;
  contractId: string;
  contractTxHash?: string;
  explorerSettlementUrl?: string;
  explorerPaymentUrl?: string;
  explorerContractUrl: string;
  explorerContractTxUrl?: string;
  registryContractUrl: string;
  registryWasmUrl: string;
}

/**
 * Build a verifiable on-chain proof payload for a tip.
 *
 * - `soroban` mode (v2 default): the Soroban `tip()` call itself transferred the XLM
 *   via the native Stellar Asset Contract inside the contract invocation. Its
 *   transaction hash (`contractTxHash`, also returned as `signature`) IS the payment
 *   transaction — there is intentionally no second Horizon payment.
 * - `horizon-fallback` mode: Soroban was unavailable/disabled and a classic Horizon
 *   payment moved the XLM. In this mode no on-chain Soroban tip receipt exists.
 */
export function buildTipProof(params: {
  postId: string;
  amount: number;
  message?: string;
  txHash?: string;
  paymentTxHash?: string;
  contractTxHash?: string;
  txMode?: TipTxMode;
}): OnchainTipProof {
  const baseHash = params.txHash || params.paymentTxHash;
  const contractTxHash = params.contractTxHash;
  const mode: TipTxMode =
    params.txMode || (contractTxHash ? 'soroban' : 'horizon-fallback');

  const settlementTxHash =
    mode === 'soroban' ? contractTxHash || baseHash : baseHash;

  return {
    postId: params.postId,
    amount: params.amount,
    message: params.message,
    mode,
    settlementTxHash,
    paymentTxHash: baseHash,
    contractId: LINKORA_SOCIAL_CONTRACT_ID,
    contractTxHash,
    explorerSettlementUrl: settlementTxHash ? explorerTxUrl(settlementTxHash) : undefined,
    explorerPaymentUrl: baseHash ? explorerTxUrl(baseHash) : undefined,
    explorerContractUrl: explorerContractUrl(),
    explorerContractTxUrl: contractTxHash ? explorerTxUrl(contractTxHash) : undefined,
    registryContractUrl: registryContractUrl(),
    registryWasmUrl: registryWasmUrl(),
  };
}
