import {
  BadRequestException,
  Body,
  Controller,
  Headers,
  HttpCode,
  Inject,
  Logger,
  Post,
  UnauthorizedException,
} from '@nestjs/common';
import { CONFIG, type Config } from '../config.js';
import { parsePaymentEvent } from './payment-event.js';
import { PaymentEventsRepository } from './payment-events.repository.js';
import { isValidSignature } from './signature.js';

@Controller('webhooks/payments')
export class WebhookController {
  private readonly logger = new Logger(WebhookController.name);

  constructor(
    @Inject(CONFIG) private readonly config: Config,
    private readonly events: PaymentEventsRepository,
  ) {}

  @Post()
  @HttpCode(200)
  async receive(
    @Body() body: unknown,
    @Headers('x-signature') signature: string | undefined,
  ): Promise<{ received: true }> {
    // The raw parser in app.ts leaves an empty body undefined.
    const rawBody = Buffer.isBuffer(body) ? body : Buffer.alloc(0);

    if (!isValidSignature(rawBody, signature, this.config.webhookSecret))
      throw new UnauthorizedException('The signature does not match');

    const event = parsePaymentEvent(rawBody);
    if (!event) throw new BadRequestException('The body is not a valid event');

    const outcome = await this.events.store(event, rawBody);
    if (outcome === 'conflict')
      this.logger.warn(
        `event ${event.id} arrived again with different content; kept the first`,
      );
    return { received: true };
  }
}
