import {
  Controller,
  Get,
  Logger,
  NotFoundException,
  Param,
} from '@nestjs/common';
import { isIdentifier } from './payment-event.js';
import { PaymentEventsRepository } from './payment-events.repository.js';
import { derivePaymentState } from './payment-state.js';

@Controller('payments')
export class PaymentsController {
  private readonly logger = new Logger(PaymentsController.name);

  constructor(private readonly events: PaymentEventsRepository) {}

  @Get(':paymentId')
  async read(@Param('paymentId') paymentId: string) {
    // An id no event could carry was never stored, and PostgreSQL would refuse some of them.
    const events = isIdentifier(paymentId)
      ? await this.events.findByPayment(paymentId)
      : [];
    if (events.length === 0)
      throw notFound('payment_not_found', 'No event names this payment');

    const state = derivePaymentState(events);
    if (!state)
      throw notFound(
        'payment_incomplete',
        'Only refunds have arrived for this payment; its amount is not known yet',
      );

    if (state.warnings.length > 0)
      this.logger.warn(`payment ${paymentId}: ${state.warnings.join(', ')}`);

    return {
      payment_id: paymentId,
      status: state.status,
      amount: state.amount,
      refunded_amount: state.refundedAmount,
      currency: state.currency,
    };
  }
}

function notFound(error: string, message: string) {
  return new NotFoundException({ statusCode: 404, error, message });
}
