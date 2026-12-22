import { derivePaymentState, type StoredEvent } from './payment-state.js';

let nextId = 0;
function event(
  type: 'created' | 'paid' | 'failed' | 'refunded',
  amount: number,
  minute = 0,
  overrides: Partial<StoredEvent> = {},
): StoredEvent {
  return {
    id: `evt_${String(nextId++).padStart(4, '0')}`,
    type: `payment.${type}`,
    occurredAt: new Date(Date.UTC(2026, 11, 22, 10, minute)),
    amount,
    currency: 'SAR',
    ...overrides,
  };
}

function permutations<T>(items: T[]): T[][] {
  if (items.length < 2) return [items];
  return items.flatMap((item, i) =>
    permutations(items.toSpliced(i, 1)).map((rest) => [item, ...rest]),
  );
}

/** Derives the state for every arrival order and requires one answer. */
function derive(...events: StoredEvent[]) {
  const [first, ...others] = permutations(events).map(derivePaymentState);
  for (const other of others) expect(other).toEqual(first);
  return first;
}

describe('derivePaymentState', () => {
  describe('the lifecycle in the brief', () => {
    it('created', () => {
      expect(derive(event('created', 100))).toEqual({
        status: 'created',
        amount: 100,
        refundedAmount: 0,
        currency: 'SAR',
        warnings: [],
      });
    });

    it('created, then paid', () => {
      expect(
        derive(event('created', 100, 0), event('paid', 100, 1)),
      ).toMatchObject({ status: 'paid', amount: 100, refundedAmount: 0 });
    });

    it('created, then failed', () => {
      expect(
        derive(event('created', 100, 0), event('failed', 100, 1)),
      ).toMatchObject({ status: 'failed', refundedAmount: 0 });
    });

    it('is partially refunded until the refunds add up', () => {
      const paid = [event('created', 100, 0), event('paid', 100, 1)];
      expect(derive(...paid, event('refunded', 99, 2))).toMatchObject({
        status: 'partially_refunded',
        refundedAmount: 99,
      });
      expect(
        derive(
          ...paid,
          event('refunded', 30, 2),
          event('refunded', 30, 3),
          event('refunded', 40, 4),
        ),
      ).toMatchObject({ status: 'refunded', refundedAmount: 100 });
    });
  });

  describe('timestamps and conflicts', () => {
    it.each([
      ['before', 1, 2],
      ['at the same time as', 1, 1],
      ['after', 2, 1],
    ])('is paid when a failure happened %s the payment', (_, failed, paid) => {
      expect(
        derive(event('failed', 100, failed), event('paid', 100, paid)),
      ).toMatchObject({ status: 'paid' });
    });

    it('ignores provider clocks that disagree with the lifecycle', () => {
      expect(
        derive(
          event('created', 100, 9),
          event('paid', 100, 5),
          event('refunded', 40, 1),
        ),
      ).toMatchObject({ status: 'partially_refunded', refundedAmount: 40 });
    });

    it('takes the amount that was paid over the one created', () => {
      expect(
        derive(event('created', 100, 5), event('paid', 90, 1)),
      ).toMatchObject({ amount: 90, warnings: ['amounts_disagree'] });
    });

    it('takes the amount created over the one that failed', () => {
      expect(
        derive(event('created', 100, 1), event('failed', 90, 2)),
      ).toMatchObject({ status: 'failed', amount: 100 });
    });

    it('takes the latest of two events of one type', () => {
      for (const type of ['paid', 'created', 'failed'] as const)
        expect(derive(event(type, 100, 1), event(type, 90, 2))).toMatchObject({
          amount: 90,
        });
    });

    it('breaks a tie by event id', () => {
      expect(
        derive(
          event('paid', 90, 1, { id: 'evt_b' }),
          event('paid', 100, 1, { id: 'evt_a' }),
        ),
      ).toMatchObject({ amount: 90 });
    });
  });

  describe('incomplete history', () => {
    it('knows nothing without events', () => {
      expect(derivePaymentState([])).toBeNull();
    });

    it('does not guess the amount from refunds alone', () => {
      expect(derive(event('refunded', 40), event('refunded', 60))).toBeNull();
    });

    it('is paid without the created event', () => {
      expect(derive(event('paid', 100))).toMatchObject({ status: 'paid' });
    });

    it.each(['created', 'failed'] as const)(
      'counts a refund when only %s is known, since only a paid payment is refunded',
      (type) => {
        expect(derive(event(type, 100), event('refunded', 40))).toMatchObject({
          status: 'partially_refunded',
          amount: 100,
        });
        expect(derive(event(type, 100), event('refunded', 100))).toMatchObject({
          status: 'refunded',
        });
      },
    );
  });

  describe('money', () => {
    it('reports refunds above the amount as they are, and warns', () => {
      expect(
        derive(
          event('paid', 100),
          event('refunded', 80, 1),
          event('refunded', 80, 2),
        ),
      ).toMatchObject({
        status: 'refunded',
        amount: 100,
        refundedAmount: 160,
        warnings: ['refunds_exceed_amount'],
      });
    });

    it('never adds currencies together', () => {
      expect(
        derive(
          event('paid', 100),
          event('refunded', 40, 1),
          event('refunded', 60, 2, { currency: 'USD' }),
        ),
      ).toMatchObject({
        status: 'partially_refunded',
        refundedAmount: 40,
        currency: 'SAR',
        warnings: ['refund_in_another_currency'],
      });
    });

    it.each(['created', 'failed'] as const)(
      'takes a refund in another currency as proof that a %s payment was paid',
      (type) => {
        expect(
          derive(
            event(type, 100),
            event('refunded', 100, 1, { currency: 'USD' }),
          ),
        ).toMatchObject({ status: 'paid', amount: 100, refundedAmount: 0 });
      },
    );

    it('stays exact where floating point riyals would not', () => {
      // 0.1 + 0.2 !== 0.3 in riyals.
      expect(
        derive(
          event('paid', 30),
          event('refunded', 10, 1),
          event('refunded', 20, 2),
        ),
      ).toMatchObject({ status: 'refunded', refundedAmount: 30 });
    });
  });
});
