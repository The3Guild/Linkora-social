import {
  Controller,
  Get,
  Param,
  HttpCode,
  HttpStatus,
  BadRequestException,
} from '@nestjs/common';
import { CreatorsService } from './creators.service';
import { StrKey } from '@stellar/stellar-sdk';

/**
 * Creator on-chain stats API — protected by x402 micropayments.
 *
 * The X402Middleware is applied to all routes under /api/creators in
 * creators.module.ts. An agent (or any HTTP client) must include a valid
 * X-Payment-Signature header containing a signed Soroban SAC auth entry
 * before this controller processes the request.
 *
 * Example (after x402 payment):
 *   GET /api/creators/GABC...XYZ/stats
 *
 * Returns live on-chain data from the Linkora Social Soroban contract:
 *   - cumulative net earnings (after 0.5% protocol fee)
 *   - total tip count
 *   - registered handle (if any)
 */
@Controller('creators')
export class CreatorsController {
  constructor(private readonly creatorsService: CreatorsService) {}

  /**
   * Health-check / discovery endpoint — no payment required.
   * MUST be declared before :address/stats so Express doesn't match
   * "x402" as the :address parameter.
   */
  @Get('x402/info')
  @HttpCode(HttpStatus.OK)
  getX402Info() {
    const network =
      process.env.STELLAR_NETWORK === 'public' ? 'stellar:public' : 'stellar:testnet';
    const priceStroops = process.env.X402_PRICE_STROOPS ?? '10000';
    const paymentToken =
      process.env.X402_PAYMENT_TOKEN ??
      process.env.LINKORA_TIP_TOKEN_CONTRACT ??
      'CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC';
    const facilitatorUrl =
      process.env.X402_FACILITATOR_URL ?? 'https://x402.org/facilitator';
    const payTo =
      process.env.X402_PAY_TO_ADDRESS ??
      'GBPONAGI55WMCMZFU2XIAY6IOV72G4BA2YYHWVJL7BEJKFG6SMEYOUEC';
    const demoMode = (process.env.X402_DEMO_MODE ?? 'true') !== 'false';

    return {
      description:
        'Linkora Social creator on-chain stats API, protected by x402 micropayments (Stellar). ' +
        'An AI agent or any HTTP client pays a small XLM fee per query by signing a Soroban SAC auth entry.',
      contractId:
        process.env.LINKORA_SOCIAL_CONTRACT_ID ??
        'CBLY4CTFEXNRDZQRJ67WMCXEP36SVD73T6L6FGWYBXQ5HWX5POSPDTWU',
      network,
      x402Version: '1.0',
      demoMode,
      paidEndpoint: 'GET /api/creators/:address/stats',
      paymentRequired: {
        scheme: 'exact',
        payTo,
        paymentToken,
        amountStroops: priceStroops,
        amountXlm: (Number(priceStroops) / 10_000_000).toFixed(7),
        facilitator: facilitatorUrl,
      },
      docs: 'https://developers.stellar.org/docs/build/agentic-payments/x402',
      agentDemo: 'npm run demo:agent (from the demo/ directory)',
    };
  }

  /**
   * Get on-chain tip stats for a creator by their Stellar G-address.
   * Requires a valid x402 payment header (see X402Middleware).
   */
  @Get(':address/stats')
  @HttpCode(HttpStatus.OK)
  async getCreatorStats(@Param('address') address: string) {
    if (!StrKey.isValidEd25519PublicKey(address)) {
      throw new BadRequestException(
        `Invalid Stellar address: must be a valid G... Ed25519 public key.`,
      );
    }
    return this.creatorsService.getCreatorStats(address);
  }
}
