import { createHmac, randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import type { LoggerService } from '@nestjs/common';
import { createApp } from '../../src/app.js';

export const SECRET = 'whsec_wathba_task';

export type EventType = 'created' | 'paid' | 'failed' | 'refunded';

/** The real application on a real port, spoken to over HTTP only. */
export async function startService(databaseUrl: string) {
  process.env.WEBHOOK_SECRET = SECRET;
  process.env.DATABASE_URL = databaseUrl;
  const logs: string[] = [];
  const write = (...parts: unknown[]) =>
    void logs.push(parts.map(String).join(' '));
  const logger: LoggerService = { log: write, warn: write, error: write };

  const app = await createApp(logger);
  await app.listen(0, '127.0.0.1');
  const { port } = app.getHttpServer().address() as AddressInfo;
  const url = `http://127.0.0.1:${port}`;

  return {
    logs,
    close: () => app.close(),
    post: (body: string | Buffer, headers: Record<string, string> = {}) =>
      fetch(`${url}/webhooks/payments`, {
        method: 'POST',
        body: new Uint8Array(Buffer.from(body)),
        headers: {
          'content-type': 'application/json',
          'x-signature': sign(body),
          ...headers,
        },
      }),
    async send(event: object) {
      return (await this.post(JSON.stringify(event))).status;
    },
    async read(paymentId: string) {
      const response = await fetch(`${url}/payments/${paymentId}`);
      return {
        status: response.status,
        body: (await response.json()) as Record<string, unknown>,
      };
    },
  };
}

export function sign(body: string | Buffer, secret = SECRET) {
  return createHmac('sha256', secret).update(body).digest('hex');
}

export const newPaymentId = () => `pay_${randomUUID()}`;

export function paymentEvent(
  type: EventType,
  paymentId: string,
  amount: number,
  overrides: object = {},
) {
  return {
    id: `evt_${randomUUID()}`,
    type: `payment.${type}`,
    created_at: new Date().toISOString(),
    data: { payment_id: paymentId, amount, currency: 'SAR' },
    ...overrides,
  };
}
