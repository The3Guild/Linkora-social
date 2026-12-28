export const STELLAR_NETWORK = (process.env.EXPO_PUBLIC_STELLAR_NETWORK || 'testnet') as
  | 'testnet'
  | 'public';

export const HORIZON_URL =
  process.env.EXPO_PUBLIC_STELLAR_HORIZON_URL ||
  (STELLAR_NETWORK === 'public'
    ? 'https://horizon.stellar.org'
    : 'https://horizon-testnet.stellar.org');

export const SOROBAN_RPC_URL =
  process.env.EXPO_PUBLIC_SOROBAN_RPC_URL ||
  (STELLAR_NETWORK === 'public'
    ? 'https://soroban.stellar.org'
    : 'https://soroban-testnet.stellar.org');

// Linkora Social Soroban contract v2 (atomic XLM/asset tipping + creator handles).
// Deployed to Stellar testnet via Stellar Registry: unverified/linkora-social (Wasm v0.1.0).
// Built for Stellar Hacks: Full Orbit.
export const LINKORA_SOCIAL_CONTRACT_ID =
  process.env.EXPO_PUBLIC_LINKORA_SOCIAL_CONTRACT_ID ||
  'CBLY4CTFEXNRDZQRJ67WMCXEP36SVD73T6L6FGWYBXQ5HWX5POSPDTWU';

// Canonical native XLM Stellar Asset Contract (SAC) for each network.
export const NATIVE_XLM_SAC =
  process.env.EXPO_PUBLIC_TIP_TOKEN_CONTRACT ||
  (STELLAR_NETWORK === 'public'
    ? 'CAS3J7GYLGXMF6TDJBBYYSE3HQ6BBSMLNUQ34T6TZMYMW2EVH34XOWMA'
    : 'CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC');

export const STELLAR_REGISTRY_NAME = 'unverified/linkora-social';
export const STELLAR_REGISTRY_WASM_VERSION = '0.1.0';

const EXPLORER_BASE = 'https://stellar.expert/explorer';
const REGISTRY_WEB_BASE =
  STELLAR_NETWORK === 'public' ? 'https://rgstry.xyz' : 'https://testnet.rgstry.xyz';

export function explorerTxUrl(hash: string): string {
  return `${EXPLORER_BASE}/${STELLAR_NETWORK}/tx/${hash}`;
}

export function explorerContractUrl(contractId = LINKORA_SOCIAL_CONTRACT_ID): string {
  return `${EXPLORER_BASE}/${STELLAR_NETWORK}/contract/${contractId}`;
}

export function explorerAccountUrl(address: string): string {
  return `${EXPLORER_BASE}/${STELLAR_NETWORK}/account/${address}`;
}

export function registryContractUrl(): string {
  return `${REGISTRY_WEB_BASE}/contracts/${STELLAR_REGISTRY_NAME}`;
}

export function registryWasmUrl(): string {
  return `${REGISTRY_WEB_BASE}/wasms/${STELLAR_REGISTRY_NAME}/v/${STELLAR_REGISTRY_WASM_VERSION}`;
}
