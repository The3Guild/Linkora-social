// Shared configuration for the Linkora Social Stellar Hacks: Full Orbit judge demo.
// Everything here is public on-chain testnet data — no secrets required.

export const NETWORK = 'testnet';
export const NETWORK_PASSPHRASE_LABEL = 'Test SDF Network ; September 2015';

export const SOROBAN_RPC_URL =
  process.env.SOROBAN_RPC_URL || 'https://soroban-testnet.stellar.org';
export const HORIZON_URL =
  process.env.STELLAR_HORIZON_URL || 'https://horizon-testnet.stellar.org';
export const FRIENDBOT_URL =
  process.env.STELLAR_FRIENDBOT_URL || 'https://friendbot.stellar.org';

// Linkora Social Soroban contract — deployed to Stellar testnet via Stellar Registry.
export const CONTRACT_ID =
  process.env.LINKORA_SOCIAL_CONTRACT_ID ||
  'CBLY4CTFEXNRDZQRJ67WMCXEP36SVD73T6L6FGWYBXQ5HWX5POSPDTWU';

// Expected sha256 of the contract Wasm (matches on-chain executable + Stellar Registry entry).
export const EXPECTED_WASM_HASH =
  'fe76f71bd20a254649bfe20117bc951ded69d8ff435e8f6158117ec5ddf4299e';

// Expected sha256 of the SEP-46/SEP-58 source archive (contracts/artifacts/linkora-social-source.tar.gz).
export const EXPECTED_SOURCE_SHA256 =
  '84fd900e768f6ee2e49c10d4756e3df82d8dca562f922dffa619ab34b4540362';

// Stellar Registry (testnet) publication details.
export const STELLAR_REGISTRY_CONTRACT_ID =
  'CDBL7MNO7UI5OAAIC67UIWKQ4P3S6RVQSFCQXUHUW6TOFCXSYRPNHY4S';
export const REGISTRY_WASM_NAME = 'unverified/linkora-social';
export const REGISTRY_CONTRACT_NAME = 'unverified/linkora-social';
export const REGISTRY_VERSION = '0.1.0';

// Native XLM Stellar Asset Contract (SAC) on testnet (CDLZ... is well-known native XLM SAC).
export const NATIVE_XLM_SAC =
  process.env.LINKORA_TIP_TOKEN_CONTRACT ||
  'CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC';

export const STROOPS_PER_XLM = 10_000_000n;

// Reference accounts from initial deployment & demo run (public addresses only).
export const REFERENCE_CREATOR_ADDRESS =
  'GAGJPEUZAF52HMG2ZND2FN44UCZ3BG7HXYJJW6PWEG3DXJG2O4VEY6UA';
export const REFERENCE_HANDLE = 'linkora';
export const REFERENCE_DEMO_POST_ID = 'full-orbit-demo-post';

export const EXPLORER_BASE = 'https://stellar.expert/explorer/testnet';
export const REGISTRY_EXPLORER_CONTRACT_URL = `https://testnet.rgstry.xyz/contracts/${REGISTRY_CONTRACT_NAME}`;
export const REGISTRY_EXPLORER_WASM_URL = `https://testnet.rgstry.xyz/wasms/${REGISTRY_WASM_NAME}/v/${REGISTRY_VERSION}`;
export const GITHUB_REPO_URL = 'https://github.com/The3Guild/Linkora-social';

export function txExplorerUrl(hash) {
  return `${EXPLORER_BASE}/tx/${hash}`;
}

export function contractExplorerUrl(id = CONTRACT_ID) {
  return `${EXPLORER_BASE}/contract/${id}`;
}

export function accountExplorerUrl(address) {
  return `${EXPLORER_BASE}/account/${address}`;
}

export function stroopsToXlm(stroops) {
  const v = BigInt(stroops);
  const neg = v < 0n;
  const abs = neg ? -v : v;
  const whole = abs / STROOPS_PER_XLM;
  const frac = (abs % STROOPS_PER_XLM).toString().padStart(7, '0').replace(/0+$/, '');
  return `${neg ? '-' : ''}${whole}${frac ? '.' + frac : ''}`;
}
