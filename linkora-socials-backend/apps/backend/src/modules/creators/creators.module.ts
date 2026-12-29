import { Module, MiddlewareConsumer, NestModule, RequestMethod } from '@nestjs/common';
import { CreatorsController } from './creators.controller';
import { CreatorsService } from './creators.service';
import { X402Middleware } from './x402.middleware';

/**
 * CreatorsModule — x402 agent-payment-gated creator stats API.
 *
 * Routes:
 *   GET /api/creators/x402/info          — discovery (no payment)
 *   GET /api/creators/:address/stats     — on-chain stats (requires x402 payment)
 *
 * The X402Middleware is applied only to `/:address/stats` so the discovery
 * endpoint remains freely accessible for agents to learn what payment to send.
 *
 * StellarModule is @Global() so StellarService is already in the DI tree.
 */
@Module({
  controllers: [CreatorsController],
  providers: [CreatorsService],
})
export class CreatorsModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer
      .apply(X402Middleware)
      // Apply x402 to the stats endpoint only — not to the info/discovery route.
      .forRoutes({ path: 'creators/*/stats', method: RequestMethod.GET });
  }
}
