import { Inject, Injectable } from '@nestjs/common';
import pg from 'pg';
import type { KnownType, PaymentEvent } from './payment-event.js';
import type { StoredEvent } from './payment-state.js';

@Injectable()
export class PaymentEventsRepository {
  // Named explicitly: tsc writes pg.Pool as Object in the metadata Nest reads.
  constructor(@Inject(pg.Pool) private readonly pool: pg.Pool) {}

  /**
   * Stores an event once. The primary key decides, so any number of simultaneous copies still
   * leave one row. `conflict` means the id was already used for different content.
   */
  async store(
    event: PaymentEvent,
    rawBody: Buffer,
  ): Promise<'stored' | 'duplicate' | 'conflict'> {
    const content = [
      event.id,
      event.type,
      event.occurredAt.toISOString(),
      event.payment?.paymentId ?? null,
      event.payment?.amount ?? null,
      event.payment?.currency ?? null,
    ];

    const inserted = await this.pool.query(
      `INSERT INTO payment_events
         (event_id, type, occurred_at, payment_id, amount, currency, raw_body)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (event_id) DO NOTHING`,
      [...content, rawBody],
    );
    if (inserted.rowCount === 1) return 'stored';

    const same = await this.pool.query(
      `SELECT 1 FROM payment_events
       WHERE event_id = $1
         AND (type, occurred_at, payment_id, amount, currency)
             IS NOT DISTINCT FROM ($2::text, $3::timestamptz, $4::text, $5::bigint, $6::text)`,
      content,
    );
    return same.rowCount === 1 ? 'duplicate' : 'conflict';
  }

  /** The events a payment's state is derived from. Unknown types have no payment_id. */
  async findByPayment(paymentId: string): Promise<StoredEvent[]> {
    const { rows } = await this.pool.query<{
      event_id: string;
      type: KnownType;
      occurred_at: Date;
      amount: string;
      currency: string;
    }>(
      `SELECT event_id, type, occurred_at, amount, currency
       FROM payment_events WHERE payment_id = $1`,
      [paymentId],
    );
    return rows.map((row) => ({
      id: row.event_id,
      type: row.type,
      occurredAt: row.occurred_at,
      // pg returns bigint as text. Validation keeps every amount within Number's exact range.
      amount: Number(row.amount),
      currency: row.currency,
    }));
  }
}
