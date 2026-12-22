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
  // In halalas, so up to ten billion riyals. Keeps every sum of refunds exact in a JS number.
  amount: z
    .int()
    .positive()
    .max(10 ** 12),
  currency: z.string().regex(/^[A-Z]{3}$/),
});

/** Names the fields that are wrong, never their values, so the message is safe to log. */
export class InvalidEventError extends Error {
  constructor(fields: string[]) {
    super(`The body is not a valid event: ${fields.join(', ')}`);
  }
}

/** Throws InvalidEventError when the body is not a valid event. */
export function parsePaymentEvent(rawBody: Buffer): PaymentEvent {
  let json: unknown;
  try {
    json = JSON.parse(
      new TextDecoder('utf-8', { fatal: true }).decode(rawBody),
    );
  } catch {
    throw new InvalidEventError(['not JSON']);
  }

  const event = envelope.safeParse(json);
  if (!event.success) throw invalid(event.error);
  const { id, type, created_at: occurredAt, data } = event.data;

  if (!isKnownType(type)) return { id, type, occurredAt, payment: null };

  const payment = paymentData.safeParse(data);
  if (!payment.success) throw invalid(payment.error, 'data');
  const { payment_id: paymentId, amount, currency } = payment.data;
  return { id, type, occurredAt, payment: { paymentId, amount, currency } };
}

function invalid(error: z.ZodError, ...parent: string[]) {
  const fields = error.issues.map((issue) =>
    [...parent, ...issue.path].join('.'),
  );
  return new InvalidEventError(fields.map((field) => field || 'not an object'));
}

function isKnownType(type: string): type is KnownType {
  return (KNOWN_TYPES as readonly string[]).includes(type);
}
