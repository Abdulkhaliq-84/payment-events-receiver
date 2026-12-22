import { Inject, Module, type OnApplicationShutdown } from '@nestjs/common';
import pg from 'pg';
import { CONFIG, loadConfig, type Config } from './config.js';
import { createPool } from './database.js';
import { PaymentEventsRepository } from './payments/payment-events.repository.js';
import { PaymentsController } from './payments/payments.controller.js';
import { WebhookController } from './payments/webhook.controller.js';

@Module({
  controllers: [WebhookController, PaymentsController],
  providers: [
    { provide: CONFIG, useFactory: () => loadConfig() },
    {
      provide: pg.Pool,
      useFactory: (config: Config) => createPool(config.databaseUrl),
      inject: [CONFIG],
    },
    PaymentEventsRepository,
  ],
})
export class AppModule implements OnApplicationShutdown {
  // Named explicitly: tsc writes pg.Pool as Object in the metadata Nest reads.
  constructor(@Inject(pg.Pool) private readonly pool: pg.Pool) {}

  /** Runs after the HTTP server has finished its open requests. */
  async onApplicationShutdown() {
    await this.pool.end();
  }
}
