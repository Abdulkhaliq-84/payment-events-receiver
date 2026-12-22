import { z } from 'zod';

const KNOWN_TYPES = [
  'payment.created',
  'payment.paid',
  'payment.failed',
  'payment.refunded',
] as const;
export type KnownType = (typeof KNOWN_TYPES)[number];

export interface PaymentEvent {
  id: string;
  type: string;
  occurredAt: Date;
  /** Null for a type this service does not know yet. */
  payment: { paymentId: string; amount: number; currency: string } | null;
}

// Printable ASCII only: an identifier is a token, and PostgreSQL cannot store a NUL in text.
const identifier = z.string().regex(/^[\x21-\x7e]{1,255}$/);

export const isIdentifier = (text: string) =>
  identifier.safeParse(text).success;

const YEAR_10000 = Date.UTC(10000, 0);
// zod rejects dates that do not exist; the range is what timestamptz can read back from ISO text.
const instant = z.iso
  .datetime({ offset: true })
  .transform((text) => new Date(text))
  .refine((date) => date.getTime() >= 0 && date.getTime() < YEAR_10000);

const envelope = z.object({
  id: identifier,
  type: z
    .string()
    .max(100)
    .regex(/^[\w-]+(\.[\w-]+)+$/),
  created_at: instant,
  data: z.record(z.string(), z.unknown()),
});

const paymentData = z.object({
  payment_id: identifier,
  amount: z.int().positive(),
  currency: z.string().regex(/^[A-Z]{3}$/),
});

/** Returns null when the body is not a valid event. */
export function parsePaymentEvent(rawBody: Buffer): PaymentEvent | null {
  let json: unknown;
  try {
    json = JSON.parse(
      new TextDecoder('utf-8', { fatal: true }).decode(rawBody),
    );
  } catch {
    return null;
  }

  const event = envelope.safeParse(json);
  if (!event.success) return null;
  const { id, type, created_at: occurredAt, data } = event.data;

  if (!isKnownType(type)) return { id, type, occurredAt, payment: null };

  const payment = paymentData.safeParse(data);
  if (!payment.success) return null;
  const { payment_id: paymentId, amount, currency } = payment.data;
  return { id, type, occurredAt, payment: { paymentId, amount, currency } };
}

function isKnownType(type: string): type is KnownType {
  return (KNOWN_TYPES as readonly string[]).includes(type);
}
