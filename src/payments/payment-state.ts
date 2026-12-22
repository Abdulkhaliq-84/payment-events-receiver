import type { KnownType } from './payment-event.js';

export interface StoredEvent {
  id: string;
  type: KnownType;
  occurredAt: Date;
  amount: number;
  currency: string;
}

export interface PaymentState {
  status: 'created' | 'paid' | 'failed' | 'partially_refunded' | 'refunded';
  amount: number;
  refundedAmount: number;
  currency: string;
  /** What the provider sent that does not add up. For the log, not the response. */
  warnings: string[];
}

/**
 * The state of a payment, from all of its events in any order. Null when none of them says what
 * the payment's amount is. The reasons are in docs/DECISIONS.md, D2 and D4 to D6.
 */
export function derivePaymentState(events: StoredEvent[]): PaymentState | null {
  const paid = latest(events, 'payment.paid');
  const created = latest(events, 'payment.created');
  const failed = latest(events, 'payment.failed');
  const source = paid ?? created ?? failed;
  if (!source) return null;

  const { amount, currency } = source;
  const refunds = events.filter((e) => e.type === 'payment.refunded');
  const refundedAmount = refunds
    .filter((e) => e.currency === currency)
    .reduce((sum, e) => sum + e.amount, 0);

  // Strongest evidence first: only a paid payment can be refunded, whatever the refund's currency,
  // and a paid one did not fail.
  let status: PaymentState['status'] = 'created';
  if (refundedAmount >= amount) status = 'refunded';
  else if (refundedAmount > 0) status = 'partially_refunded';
  else if (paid || refunds.length > 0) status = 'paid';
  else if (failed) status = 'failed';

  const warnings: string[] = [];
  if (refundedAmount > amount) warnings.push('refunds_exceed_amount');
  if (refunds.some((e) => e.currency !== currency))
    warnings.push('refund_in_another_currency');
  if (
    events.some(
      (e) =>
        e.type !== 'payment.refunded' &&
        (e.amount !== amount || e.currency !== currency),
    )
  )
    warnings.push('amounts_disagree');

  return { status, amount, refundedAmount, currency, warnings };
}

/** The latest event of a type by provider time, then by id, so arrival order cannot matter. */
function latest(events: StoredEvent[], type: KnownType) {
  return events
    .filter((e) => e.type === type)
    .reduce<StoredEvent | undefined>((a, b) => {
      if (!a) return b;
      const byTime = a.occurredAt.getTime() - b.occurredAt.getTime();
      return byTime > 0 || (byTime === 0 && a.id > b.id) ? a : b;
    }, undefined);
}
