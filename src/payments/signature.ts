import { createHmac, timingSafeEqual } from 'node:crypto';

/** Checks the lowercase hex HMAC-SHA256 of the exact bytes received, in constant time. */
export function isValidSignature(
  rawBody: Buffer,
  signature: string | undefined,
  secret: string,
): boolean {
  if (!signature) return false;
  const expected = Buffer.from(
    createHmac('sha256', secret).update(rawBody).digest('hex'),
  );
  const received = Buffer.from(signature);
  // timingSafeEqual throws when the lengths differ.
  return (
    received.length === expected.length && timingSafeEqual(received, expected)
  );
}
