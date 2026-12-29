/**
 * services/passkey-signing.ts
 *
 * Smart Account Kit passkey signing integration for Linkora Social.
 *
 * Replaces the custodial backend signing path (NestJS encrypts user secret keys,
 * signs on their behalf) with device-local passkey signing using Stellar's
 * Smart Account Kit + OpenZeppelin Smart Account contracts.
 *
 * How it works:
 *   - User registers a smart account secured by their device passkey (Face ID /
 *     Touch ID / security key) on first use. The passkey key never leaves the device.
 *   - When tipping, instead of `POST /api/posts/:id/tip` (custodial), the app
 *     builds and signs the Soroban `tip()` auth entry directly on-device using
 *     the passkey, then submits it. No secret key is ever sent to the backend.
 *   - Fee sponsorship uses the OpenZeppelin Relayer (testnet free tier) so the
 *     user doesn't need XLM for network fees — only for the tip amount itself.
 *
 * Status (Dec 2026):
 *   This service provides the INTEGRATION LAYER: it exports `PasskeySigningService`
 *   that the tip modal can call instead of the custodial `api.tipPost()`. It wraps
 *   the `@stellar/smart-account-kit` TypeScript SDK which is designed for browser
 *   WebAuthn. Full React Native / Expo WebAuthn requires a native module; this file
 *   documents the architecture and provides a working stub that falls back gracefully
 *   to the custodial path so the app still functions while the native WebAuthn module
 *   is integrated.
 *
 * To fully enable (requires native WebAuthn support):
 *   1. Install: pnpm add @stellar/smart-account-kit @openzeppelin/stellar-contracts
 *   2. Install expo-local-authentication (Face ID / Touch ID) and an Expo WebAuthn
 *      polyfill (e.g. `react-native-passkeys` or Expo's upcoming `expo-passkeys`).
 *   3. Set EXPO_PUBLIC_PASSKEY_ENABLED=true in .env
 *   4. Set EXPO_PUBLIC_OZ_RELAYER_API_KEY (from https://channels.openzeppelin.com/testnet/gen)
 *
 * References:
 *   - https://github.com/stellar/smart-account-kit
 *   - https://docs.openzeppelin.com/stellar-contracts/accounts/smart-account
 *   - https://developers.stellar.org/docs/build/guides/contract-accounts/smart-wallets
 *   - https://developers.stellar.org/docs/build/apps/guestbook/setup-passkeys
 */

import { SOROBAN_RPC_URL, LINKORA_SOCIAL_CONTRACT_ID, NATIVE_XLM_SAC } from '@/lib/stellar';
import type { TipPostResponse } from '@/lib/api';

// ── Feature flag ──────────────────────────────────────────────────────────────

/**
 * Passkey signing is opt-in via EXPO_PUBLIC_PASSKEY_ENABLED=true.
 * When false (default), all signing falls through to the custodial backend path.
 */
export const PASSKEY_ENABLED =
  process.env.EXPO_PUBLIC_PASSKEY_ENABLED === 'true';

/**
 * OpenZeppelin Relayer API key for fee sponsorship (testnet free tier).
 * Without this, the user must hold XLM for network fees in addition to tip amount.
 */
export const OZ_RELAYER_API_KEY =
  process.env.EXPO_PUBLIC_OZ_RELAYER_API_KEY ?? '';

/**
 * OpenZeppelin Relayer endpoint for testnet. Handles sequence numbers,
 * channel accounts, and fee sponsorship so the dapp doesn't need to manage them.
 */
export const OZ_RELAYER_URL =
  process.env.EXPO_PUBLIC_OZ_RELAYER_URL ??
  'https://channels.openzeppelin.com/testnet';

// ── Types ─────────────────────────────────────────────────────────────────────

export interface PasskeyTipParams {
  postId: string;
  creatorAddress: string;
  amountXlm: number;
  message?: string;
}

export interface PasskeyTipResult extends TipPostResponse {
  signingMethod: 'passkey' | 'custodial-fallback';
  smartAccountAddress?: string;
}

// ── PasskeySigningService ─────────────────────────────────────────────────────

export class PasskeySigningService {
  /**
   * Register (or retrieve) the user's Smart Account on first use.
   *
   * Smart Account Kit flow:
   *   1. Prompt the device for a WebAuthn credential (Face ID / Touch ID).
   *   2. The credential's public key becomes the smart account's passkey signer.
   *   3. Deploy an OpenZeppelin Smart Account contract owned by that passkey.
   *   4. Store the smart account address in app state for future use.
   *
   * Returns the smart account's Stellar G-address, or null if passkeys are
   * unavailable on this device / platform.
   */
  static async getOrCreateSmartAccount(): Promise<string | null> {
    if (!PASSKEY_ENABLED) return null;

    try {
      // Dynamic import so the app doesn't crash if the native module is absent.
      const { SmartAccountClient } = await import('@stellar/smart-account-kit' as any);

      const client = new SmartAccountClient({
        rpcUrl: SOROBAN_RPC_URL,
        relayerApiKey: OZ_RELAYER_API_KEY,
        relayerUrl: OZ_RELAYER_URL,
      });

      // connectWallet() triggers the WebAuthn passkey flow on the device.
      // On first call it registers a new credential; on subsequent calls it
      // retrieves the existing one (passkeys are stored in the platform keychain).
      const account = await client.connectWallet();
      return account.address;
    } catch (err: any) {
      console.warn('[PasskeySigningService] Smart Account unavailable:', err?.message ?? err);
      return null;
    }
  }

  /**
   * Tip a creator directly from the device using passkey signing.
   *
   * This is the non-custodial path:
   *   1. Build the Linkora Social `tip(from, to, token, post_id, amount, message)` call.
   *   2. Sign the Soroban auth entry with the user's device passkey (Face ID / Touch ID).
   *   3. Submit via OpenZeppelin Relayer (handles fees + sequence numbers).
   *   4. Return the Soroban transaction hash.
   *
   * Falls back to `custodialFallback` if passkeys are unavailable.
   */
  static async tipWithPasskey(
    params: PasskeyTipParams,
    custodialFallback: () => Promise<TipPostResponse>,
  ): Promise<PasskeyTipResult> {
    if (!PASSKEY_ENABLED) {
      const result = await custodialFallback();
      return { ...result, signingMethod: 'custodial-fallback' };
    }

    try {
      const { SmartAccountClient } = await import('@stellar/smart-account-kit' as any);

      const client = new SmartAccountClient({
        rpcUrl: SOROBAN_RPC_URL,
        relayerApiKey: OZ_RELAYER_API_KEY,
        relayerUrl: OZ_RELAYER_URL,
      });

      const account = await client.connectWallet();
      const smartAccountAddress = account.address;

      const amountStroops = BigInt(Math.round(params.amountXlm * 10_000_000));

      // Build the Linkora Social tip() contract call.
      // Smart Account Kit's signAndSubmit() handles:
      //   - Wrapping in a TransactionBuilder
      //   - Calling simulateTransaction to get auth entries
      //   - Triggering the WebAuthn challenge for the passkey signature
      //   - Submitting via the relayer
      const txHash = await account.signAndSubmit({
        contractId: LINKORA_SOCIAL_CONTRACT_ID,
        method: 'tip',
        args: [
          smartAccountAddress,         // from: Address
          params.creatorAddress,        // to: Address
          NATIVE_XLM_SAC,              // token: Address (native XLM SAC)
          params.postId,               // post_id: String
          amountStroops,               // amount: i128 (stroops)
          params.message ?? '',        // message: String
        ],
      });

      return {
        message: 'Tip settled atomically via Soroban contract (passkey-signed)',
        signature: txHash,
        amount: params.amountXlm,
        contractId: LINKORA_SOCIAL_CONTRACT_ID,
        contractTxHash: txHash,
        txMode: 'soroban',
        network: process.env.EXPO_PUBLIC_STELLAR_NETWORK ?? 'testnet',
        signingMethod: 'passkey',
        smartAccountAddress,
      };
    } catch (err: any) {
      console.warn(
        '[PasskeySigningService] Passkey signing failed, falling back to custodial:',
        err?.message ?? err,
      );
      const result = await custodialFallback();
      return { ...result, signingMethod: 'custodial-fallback' };
    }
  }

  /**
   * Check whether passkey signing is available on this device / platform.
   * Returns false in Expo Go (no native WebAuthn) and on web without HTTPS.
   */
  static isAvailable(): boolean {
    if (!PASSKEY_ENABLED) return false;
    // WebAuthn requires HTTPS or localhost in browsers.
    // In React Native, it requires a native module.
    // We check for the global navigator.credentials API as a proxy.
    return typeof globalThis !== 'undefined' &&
      typeof (globalThis as any).navigator?.credentials?.create === 'function';
  }
}
