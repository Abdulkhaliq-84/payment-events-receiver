import { isValidSignature } from './signature.js';

// The worked example from the assessment brief, section 4.
const secret = 'whsec_wathba_task';
const body = Buffer.from(
  '{"id":"evt_0001","type":"payment.created","created_at":"2026-12-22T10:15:30.000Z","data":{"payment_id":"pay_1042","amount":15075,"currency":"SAR"}}',
);
const signature =
  '0142d8b8810ca47918050fe4f98fcac7c5bf19ba7722431408350aa0f80f19c2';

describe('isValidSignature', () => {
  it("accepts the brief's example", () => {
    expect(body).toHaveLength(147);
    expect(isValidSignature(body, signature, secret)).toBe(true);
  });

  it('rejects a body changed by one byte', () => {
    const changed = Buffer.from(body);
    changed[changed.length - 1] ^= 1;
    expect(isValidSignature(changed, signature, secret)).toBe(false);
  });

  it('rejects another secret', () => {
    expect(isValidSignature(body, signature, 'another')).toBe(false);
  });

  it.each([
    ['missing', undefined],
    ['empty', ''],
    ['too short', signature.slice(0, -1)],
    ['too long', signature + '0'],
    ['uppercase', signature.toUpperCase()],
    ['prefixed', `sha256=${signature}`],
    ['64 characters but more than 64 bytes', 'é'.repeat(64)],
  ])('rejects a signature that is %s', (_, value) => {
    expect(isValidSignature(body, value, secret)).toBe(false);
  });
});
