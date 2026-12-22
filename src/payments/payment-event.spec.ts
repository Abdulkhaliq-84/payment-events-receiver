import { InvalidEventError, parsePaymentEvent } from './payment-event.js';

const valid = {
  id: 'evt_0001',
  type: 'payment.created',
  created_at: '2026-12-22T10:15:30.000Z',
  data: { payment_id: 'pay_1042', amount: 15075, currency: 'SAR' },
};
const parse = (event: unknown) =>
  parsePaymentEvent(Buffer.from(JSON.stringify(event)));
const withData = (data: object) => ({
  ...valid,
  data: { ...valid.data, ...data },
});

describe('parsePaymentEvent', () => {
  it('reads the four known types', () => {
    for (const type of [
      'payment.created',
      'payment.paid',
      'payment.failed',
      'payment.refunded',
    ]) {
      expect(parse({ ...valid, type })).toEqual({
        id: 'evt_0001',
        type,
        occurredAt: new Date('2026-12-22T10:15:30.000Z'),
        payment: { paymentId: 'pay_1042', amount: 15075, currency: 'SAR' },
      });
    }
  });

  it('accepts a type it does not know, without reading its data', () => {
    const event = parse({ ...valid, type: 'payment.disputed', data: { x: 1 } });
    expect(event).toMatchObject({ type: 'payment.disputed', payment: null });
  });

  it('ignores extra fields', () => {
    expect(
      parse({ ...withData({ method: 'mada' }), livemode: false }),
    ).toMatchObject({ id: 'evt_0001' });
  });

  it('converts an offset to the same instant', () => {
    const event = parse({ ...valid, created_at: '2026-12-22T13:15:30+03:00' });
    expect(event.occurredAt.toISOString()).toBe('2026-12-22T10:15:30.000Z');
  });

  it.each([
    ['not JSON', '{'],
    ['empty', ''],
    ['null', 'null'],
    ['an array', '[]'],
    ['a string', '"event"'],
  ])('rejects a body that is %s', (_, body) => {
    expect(() => parsePaymentEvent(Buffer.from(body))).toThrow(
      InvalidEventError,
    );
  });

  it('names every wrong field, but not its value', () => {
    expect(() =>
      parse(withData({ amount: 'secret', currency: 'secret' })),
    ).toThrow('The body is not a valid event: data.amount, data.currency');
  });

  it('rejects bytes that are not UTF-8', () => {
    const body = Buffer.from(JSON.stringify(valid));
    body[body.indexOf('evt_0001')] = 0xff;
    expect(() => parsePaymentEvent(body)).toThrow(InvalidEventError);
  });

  it.each([
    ['no id', { ...valid, id: undefined }],
    ['an empty id', { ...valid, id: '' }],
    ['a numeric id', { ...valid, id: 1 }],
    ['an id with a NUL, which PostgreSQL refuses', { ...valid, id: 'a\0' }],
    ['an id over 255 characters', { ...valid, id: 'x'.repeat(256) }],
    ['no type', { ...valid, type: undefined }],
    ['a type that is not a dotted name', { ...valid, type: 'banana' }],
    ['no data', { ...valid, data: undefined }],
    ['data as an array', { ...valid, type: 'payment.disputed', data: [] }],
    ['no payment_id', withData({ payment_id: undefined })],
    ['a zero amount', withData({ amount: 0 })],
    ['a negative amount', withData({ amount: -1 })],
    ['a fraction of a halala', withData({ amount: 150.75 })],
    ['an amount as a string', withData({ amount: '15075' })],
    ['an amount over ten billion riyals', withData({ amount: 10 ** 12 + 1 })],
    ['no currency', withData({ currency: undefined })],
    ['a lowercase currency', withData({ currency: 'sar' })],
  ])('rejects an event with %s', (_, event) => {
    expect(() => parse(event)).toThrow(InvalidEventError);
  });

  it.each([
    ['a date alone', '2026-12-22'],
    ['no offset', '2026-12-22T10:15:30'],
    ['a day that does not exist', '2026-02-30T10:15:30Z'],
    ['a Unix time', 1798000000],
    ['the year 0, which PostgreSQL refuses', '0000-01-01T00:00:00Z'],
    ['an instant past the year 9999', '9999-12-31T23:59:59-10:00'],
  ])('rejects a created_at with %s', (_, created_at) => {
    expect(() => parse({ ...valid, created_at })).toThrow(InvalidEventError);
  });
});
