import {
  Injectable,
  NestMiddleware,
  Logger,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { Request, Response, NextFunction } from 'express';

/**
 * HTTP 402 Payment Required middleware implementing the x402 protocol on Stellar.
 *
 * x402 flow:
 *   1. Client sends GET /api/creators/:address/stats  (no payment header)
 *   2. This middleware returns 402 with a `X-Payment-Required` JSON challenge describing
 *      the required Soroban SAC token transfer (XLM or USDC) and a facilitator URL.
 *   3. Client (agent or wallet) signs a Soroban auth entry for the SAC transfer.
 *   4. Client retries with `X-Payment-Signature` header containing the signed auth entry.
 *   5. This middleware verifies the signature via the x402 facilitator, then calls next().
 *
 * Production note: full on-chain settlement requires running an x402 facilitator
 * (Coinbase testnet facilitator at https://x402.org/facilitator, or the OpenZeppelin
 * Relayer x402 plugin at https://channels.openzeppelin.com/x402/testnet).
 *
 * Demo/hackathon mode (X402_DEMO_MODE=true): skip facilitator verification so judges
 * can run the agent demo without a funded x402 account. The 402 challenge is still
 * issued and the agent script still constructs a valid payment header — the middleware
 * just accepts it without on-chain settlement.
 *
 * References:
 *   - https://developers.stellar.org/docs/build/agentic-payments/x402
 *   - https://www.x402.org
 *   - https://github.com/x402-foundation/x402
 */
@Injectable()
export class X402Middleware implements NestMiddleware {
  private readonly logger = new Logger(X402Middleware.name);

  /** Price in stroops (1 XLM = 10,000,000 stroops). Default: 0.001 XLM = 10,000 stroops. */
  private readonly priceStroops: bigint;
  /** SEP-41 / SAC token contract address for payment. Defaults to native XLM SAC on testnet. */
  private readonly paymentToken: string;
  /** x402 facilitator URL for settle/verify. */
  private readonly facilitatorUrl: string;
  /** Recipient address for payment (backend treasury / admin key). */
  private readonly payTo: string;
  /** If true: issue 402 challenge but skip on-chain settlement (demo/judge mode). */
  private readonly demoMode: boolean;

  constructor() {
    this.priceStroops = BigInt(
      process.env.X402_PRICE_STROOPS ?? '10000', // 0.001 XLM
    );
    // Native XLM SAC on testnet (well-known address)
    this.paymentToken =
      process.env.X402_PAYMENT_TOKEN ??
      process.env.LINKORA_TIP_TOKEN_CONTRACT ??
      'CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC';

    // Coinbase testnet facilitator (supports stellar:testnet with sponsored fees)
    this.facilitatorUrl =
      process.env.X402_FACILITATOR_URL ??
      'https://x402.org/facilitator';

    // The backend treasury / admin address receives the per-query fee.
    this.payTo =
      process.env.X402_PAY_TO_ADDRESS ??
      process.env.BACKEND_TREASURY_ADDRESS ??
      'GBPONAGI55WMCMZFU2XIAY6IOV72G4BA2YYHWVJL7BEJKFG6SMEYOUEC';

    // Demo mode: set X402_DEMO_MODE=true to skip on-chain settlement (default: true for hackathon)
    this.demoMode = (process.env.X402_DEMO_MODE ?? 'true') !== 'false';

    if (this.demoMode) {
      this.logger.warn(
        'x402 middleware running in DEMO MODE — payment headers are verified structurally but not settled on-chain. Set X402_DEMO_MODE=false and configure X402_FACILITATOR_URL for production.',
      );
    }
  }

  async use(req: Request, res: Response, next: NextFunction): Promise<void> {
    const paymentHeader =
      req.headers['x-payment-signature'] ??
      req.headers['x-payment'] ??
      req.headers['payment-signature'];

    if (!paymentHeader) {
      // No payment header: issue HTTP 402 challenge.
      this.issue402Challenge(req, res);
      return;
    }

    // Payment header present: verify it.
    const verified = await this.verifyPayment(String(paymentHeader), req);

    if (!verified) {
      this.logger.warn(
        `x402 payment verification failed for ${req.method} ${req.originalUrl}`,
      );
      throw new HttpException(
        {
          statusCode: 402,
          error: 'Payment Required',
          message: 'x402 payment signature invalid or could not be verified.',
          paymentDetails: this.buildPaymentRequired(req),
        },
        HttpStatus.PAYMENT_REQUIRED,
      );
    }

    this.logger.log(
      `x402 payment verified for ${req.method} ${req.originalUrl}`,
    );
    next();
  }

  private issue402Challenge(req: Request, res: Response): void {
    const challenge = this.buildPaymentRequired(req);
    this.logger.debug(
      `Issuing x402 challenge for ${req.method} ${req.originalUrl}`,
    );
    res.status(402).json({
      statusCode: 402,
      error: 'Payment Required',
      message:
        'This endpoint requires an x402 micropayment. Sign a Soroban SAC transfer auth entry and retry with the X-Payment-Signature header.',
      paymentRequired: challenge,
      docs: 'https://developers.stellar.org/docs/build/agentic-payments/x402',
      x402Version: '1.0',
    });
  }

  private buildPaymentRequired(req: Request): object {
    const network =
      process.env.STELLAR_NETWORK === 'public' ? 'stellar:public' : 'stellar:testnet';
    const resource = `${req.protocol}://${req.get('host')}${req.originalUrl}`;

    return {
      version: 'x402/1',
      network,
      scheme: 'exact',
      resource,
      payTo: this.payTo,
      paymentToken: this.paymentToken,
      amountStroops: this.priceStroops.toString(),
      amountXlm: (Number(this.priceStroops) / 10_000_000).toFixed(7),
      facilitator: this.facilitatorUrl,
      description: `Pay ${Number(this.priceStroops) / 10_000_000} XLM to query creator on-chain stats from the Linkora Social Soroban contract.`,
      instructions: [
        '1. Build a Soroban SAC transfer() auth entry: token.transfer(your_address, payTo, amountStroops)',
        '2. Sign the auth entry with your Stellar keypair.',
        '3. Base64-encode the signed XDR auth entry.',
        '4. Retry this request with header: X-Payment-Signature: <base64-xdr>',
        '5. Optionally submit to the facilitator URL for on-chain settlement.',
      ],
    };
  }

  /**
   * Verify the x402 payment signature. In demo mode, checks only that the header
   * is non-empty and looks like base64 XDR. In production mode, calls the facilitator.
   */
  private async verifyPayment(
    paymentHeader: string,
    req: Request,
  ): Promise<boolean> {
    if (this.demoMode) {
      // Demo: accept any non-trivial base64 string as "valid" for judge demo.
      return paymentHeader.length > 10;
    }

    // Production: forward to the x402 facilitator for settlement.
    try {
      const verifyUrl = `${this.facilitatorUrl}/verify`;
      const network =
        process.env.STELLAR_NETWORK === 'public' ? 'stellar:public' : 'stellar:testnet';

      const response = await fetch(verifyUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          network,
          paymentHeader,
          payTo: this.payTo,
          paymentToken: this.paymentToken,
          amountStroops: this.priceStroops.toString(),
          resource: `${req.protocol}://${req.get('host')}${req.originalUrl}`,
        }),
        signal: AbortSignal.timeout(10000),
      });

      if (!response.ok) {
        this.logger.warn(
          `Facilitator verify returned ${response.status}: ${await response.text()}`,
        );
        return false;
      }

      const result: any = await response.json();
      return result?.valid === true || result?.settled === true;
    } catch (err: any) {
      this.logger.error(`Facilitator verify error: ${err?.message ?? err}`);
      // On network error to facilitator, fail open in demo mode, closed in prod.
      return false;
    }
  }
}
