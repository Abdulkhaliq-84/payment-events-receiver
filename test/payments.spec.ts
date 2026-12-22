import { gzipSync } from 'node:zlib';
import pg from 'pg';
import { inject } from 'vitest';
import {
  newPaymentId,
  paymentEvent,
  sign,
  startService,
} from './support/service.js';

let service: Awaited<ReturnType<typeof startService>>;
let db: pg.Pool;

beforeAll(async () => {
  service = await startService(inject('databaseUrl'));
  db = new pg.Pool({ connectionString: inject('databaseUrl') });
});
afterAll(async () => {
  await service.close();
  await db.end();
});

async function storedRows(column: 'event_id' | 'payment_id', value: string) {
  const { rows } = await db.query(
    `SELECT * FROM payment_events WHERE ${column} = $1`,
    [value],
  );
  return rows;
}

describe('POST /webhooks/payments', () => {
  it("accepts the brief's example with the brief's signature", async () => {
    const body =
      '{"id":"evt_0001","type":"payment.created","created_at":"2026-12-22T10:15:30.000Z","data":{"payment_id":"pay_1042","amount":15075,"currency":"SAR"}}';
    const response = await service.post(body, {
      'x-signature':
        '0142d8b8810ca47918050fe4f98fcac7c5bf19ba7722431408350aa0f80f19c2',
    });
    expect(response.status).toBe(200);

    const [row] = await storedRows('event_id', 'evt_0001');
    expect(row.raw_body.toString()).toBe(body);
  });

  it('answers 401 to a wrong signature and stores nothing', async () => {
    const event = paymentEvent('paid', newPaymentId(), 100);
    const body = JSON.stringify(event);
    const response = await service.post(body, {
      'x-signature': sign(body, 'another secret'),
    });
    expect(response.status).toBe(401);
    expect(await storedRows('event_id', event.id)).toHaveLength(0);
  });

  it('answers 401 without a signature, even when the body is not JSON', async () => {
    expect((await service.post('{', { 'x-signature': '' })).status).toBe(401);
  });

  it('signs the bytes as sent, not the JSON they mean', async () => {
    const event = paymentEvent('paid', newPaymentId(), 100);
    const spaced = JSON.stringify(event, null, 2);
    expect((await service.post(spaced)).status).toBe(200);
    expect(
      (
        await service.post(spaced, {
          'x-signature': sign(JSON.stringify(event)),
        })
      ).status,
    ).toBe(401);
  });

  it.each(['{', '', '[]', '{"id":"evt_1"}'])(
    'answers 400 to a signed body that is not an event: %j',
    async (body) => {
      expect((await service.post(body)).status).toBe(400);
    },
  );

  it.each(['text/plain', 'application/x-www-form-urlencoded', ''])(
    'reads the body whatever its content type says: %j',
    async (contentType) => {
      const body = JSON.stringify(paymentEvent('paid', newPaymentId(), 100));
      const response = await service.post(body, {
        'content-type': contentType,
      });
      expect(response.status).toBe(200);
    },
  );

  it('checks the signature on the bytes received, before any decompression', async () => {
    const zipped = gzipSync(
      JSON.stringify(paymentEvent('paid', newPaymentId(), 100)),
    );
    const post = async (encoding: string, signature = sign(zipped)) =>
      (
        await service.post(zipped, {
          'content-encoding': encoding,
          'x-signature': signature,
        })
      ).status;
    expect(await post('gzip')).toBe(400); // Signed by the provider, but not JSON.
    expect(await post('gzip', 'wrong')).toBe(401);
    expect(await post('bogus', 'wrong')).toBe(401);
  });

  it('answers 413 to a body over 256 KiB', async () => {
    expect((await service.post('x'.repeat(256 * 1024 + 1))).status).toBe(413);
  });

  it('stores an unknown type without touching the payment', async () => {
    const id = newPaymentId();
    await service.send(paymentEvent('paid', id, 100));
    const disputed = {
      ...paymentEvent('paid', id, 100),
      type: 'payment.disputed',
    };
    expect(await service.send(disputed)).toBe(200);
    expect(await storedRows('event_id', disputed.id)).toHaveLength(1);
    expect((await service.read(id)).body).toMatchObject({ status: 'paid' });
  });

  it('logs which field made it refuse a signed event, without its content', async () => {
    const event = paymentEvent('paid', 'pay_secret', 1.5);
    expect(await service.send(event)).toBe(400);
    const line = service.logs.at(-1);
    expect(line).toContain('data.amount');
    expect(line).not.toContain('pay_secret');
  });

  it('logs the name of a type it does not know', async () => {
    await service.send(
      paymentEvent('paid', newPaymentId(), 1, { type: 'payment.new' }),
    );
    expect(service.logs.at(-1)).toContain('payment.new');
  });

  it('stores the extremes that validation allows', async () => {
    const id = '~'.repeat(255);
    const event = paymentEvent('paid', id, 10 ** 12, {
      created_at: '9999-12-31T23:59:59.999Z',
    });
    expect(await service.send(event)).toBe(200);
    expect((await service.read(id)).body).toMatchObject({
      amount: 10 ** 12,
    });
  });
});

describe('GET /payments/{payment_id}', () => {
  it('answers exactly the shape in the brief', async () => {
    const id = newPaymentId();
    await service.send(paymentEvent('created', id, 15075));
    await service.send(paymentEvent('paid', id, 15075));
    expect(await service.read(id)).toEqual({
      status: 200,
      body: {
        payment_id: id,
        status: 'paid',
        amount: 15075,
        refunded_amount: 0,
        currency: 'SAR',
      },
    });
  });

  it('answers in the currency of the payment', async () => {
    const id = newPaymentId();
    const data = { payment_id: id, amount: 100, currency: 'USD' };
    await service.send(paymentEvent('paid', id, 100, { data }));
    expect((await service.read(id)).body).toMatchObject({ currency: 'USD' });
  });

  it.each([newPaymentId(), '%00', 'a%20b', 'x'.repeat(300)])(
    'answers 404 for a payment never heard of: %s',
    async (id) => {
      expect(await service.read(id)).toMatchObject({
        status: 404,
        body: { error: 'payment_not_found' },
      });
    },
  );

  it('answers 404 while only a refund is known, then the full state', async () => {
    const id = newPaymentId();
    await service.send(paymentEvent('refunded', id, 40));
    expect(await service.read(id)).toMatchObject({
      status: 404,
      body: { error: 'payment_incomplete' },
    });
    await service.send(paymentEvent('paid', id, 100));
    expect(await service.read(id)).toMatchObject({
      status: 200,
      body: { status: 'partially_refunded', amount: 100, refunded_amount: 40 },
    });
  });
});

describe('a provider and a network as they are in real life', () => {
  it('counts an event once when 20 copies arrive together', async () => {
    const id = newPaymentId();
    await service.send(paymentEvent('paid', id, 100));
    const refund = paymentEvent('refunded', id, 40);
    const answers = await Promise.all(
      Array.from({ length: 20 }, () => service.send(refund)),
    );
    expect(answers).toEqual(Array(20).fill(200));
    expect(await storedRows('event_id', refund.id)).toHaveLength(1);
    expect((await service.read(id)).body).toMatchObject({
      status: 'partially_refunded',
      refunded_amount: 40,
    });
  });

  it('counts every one of 20 different refunds that arrive together', async () => {
    const id = newPaymentId();
    await service.send(paymentEvent('paid', id, 100));
    await Promise.all(
      Array.from({ length: 20 }, () =>
        service.send(paymentEvent('refunded', id, 5)),
      ),
    );
    expect((await service.read(id)).body).toMatchObject({
      status: 'refunded',
      refunded_amount: 100,
    });
  });

  it('gives the same state when events arrive backwards', async () => {
    const id = newPaymentId();
    const at = (minute: number) => ({
      created_at: `2026-12-22T10:0${minute}:00Z`,
    });
    const events = [
      paymentEvent('created', id, 100, at(0)),
      paymentEvent('failed', id, 100, at(1)),
      paymentEvent('paid', id, 100, at(2)),
      paymentEvent('refunded', id, 30, at(3)),
      paymentEvent('refunded', id, 70, at(4)),
    ];
    for (const event of events.toReversed())
      expect(await service.send(event)).toBe(200);
    expect((await service.read(id)).body).toMatchObject({
      status: 'refunded',
      amount: 100,
      refunded_amount: 100,
    });
  });

  it.each<[string, { data?: object }]>([
    ['type', { type: 'payment.failed' } as object],
    ['created_at', { created_at: '2020-01-01T00:00:00Z' } as object],
    ['payment_id', { data: { payment_id: 'pay_other' } }],
    ['amount', { data: { amount: 999 } }],
    ['currency', { data: { currency: 'USD' } }],
  ])(
    'keeps the first of two events with one id and a different %s, and logs it',
    async (_, change) => {
      const id = newPaymentId();
      const first = paymentEvent('paid', id, 100);
      await service.send(first);
      const before = await service.read(id);
      const second = {
        ...first,
        ...change,
        data: { ...first.data, ...change.data },
      };
      expect(await service.send(second)).toBe(200);
      expect(await service.read(id)).toEqual(before);
      expect(service.logs.join('\n')).toContain(first.id);
    },
  );

  it('does not log a conflict for an identical copy', async () => {
    const event = paymentEvent('paid', newPaymentId(), 100);
    await service.send(event);
    await service.send(event);
    expect(service.logs.join('\n')).not.toContain(event.id);
  });

  it('takes the later of two payments by provider time, not by arrival', async () => {
    const id = newPaymentId();
    const at = (minute: number) => ({
      created_at: `2026-12-22T10:0${minute}:00Z`,
    });
    await service.send(paymentEvent('paid', id, 200, at(2)));
    await service.send(paymentEvent('paid', id, 100, at(1)));
    expect((await service.read(id)).body).toMatchObject({ amount: 200 });
  });

  it('counts every event of a payment with many', async () => {
    const id = newPaymentId();
    await service.send(paymentEvent('paid', id, 1000));
    await Promise.all(
      Array.from({ length: 60 }, () =>
        service.send(paymentEvent('refunded', id, 1)),
      ),
    );
    expect((await service.read(id)).body).toMatchObject({
      refunded_amount: 60,
    });
  });

  it('answers 5xx when the connection dies during the insert, and the retry counts once', async () => {
    const id = newPaymentId();
    const event = paymentEvent('paid', id, 100);
    // Another transaction holds the same event id, so the insert has to wait and can be cut.
    const blocker = await db.connect();
    try {
      await blocker.query('BEGIN');
      await blocker.query(
        `INSERT INTO payment_events (event_id, type, occurred_at, raw_body)
         VALUES ($1, 'payment.x', now(), '')`,
        [event.id],
      );
      const answer = service.send(event);
      await vi.waitFor(async () => {
        const { rowCount } = await db.query(
          `SELECT pg_terminate_backend(pid) FROM pg_stat_activity
           WHERE wait_event_type = 'Lock' AND query LIKE 'INSERT INTO payment_events%'`,
        );
        expect(rowCount).toBe(1);
      });
      expect(await answer).toBeGreaterThanOrEqual(500);
    } finally {
      await blocker.query('ROLLBACK');
      blocker.release();
    }
    expect(await service.send(event)).toBe(200);
    expect(await storedRows('event_id', event.id)).toHaveLength(1);
    expect((await service.read(id)).body).toMatchObject({ status: 'paid' });
  });

  it('answers 5xx when the database is down, so the provider retries', async () => {
    const offline = await startService('postgresql://a:b@127.0.0.1:1/none');
    try {
      const event = paymentEvent('paid', newPaymentId(), 100);
      expect(await offline.send(event)).toBeGreaterThanOrEqual(500);
      expect((await offline.read('pay_1')).status).toBeGreaterThanOrEqual(500);
    } finally {
      await offline.close();
    }
  });
});

describe('the table refuses what the code should never send', () => {
  it.each([
    ['a zero amount', 'payment.paid', 'pay_1', 0, 'SAR', 'amount_is_positive'],
    [
      'a bad currency',
      'payment.paid',
      'pay_1',
      1,
      'sar',
      'currency_is_iso_code',
    ],
    [
      'a payment without an amount',
      'payment.paid',
      'pay_1',
      null,
      'SAR',
      'known_types_are_complete',
    ],
    [
      'an unknown type tied to a payment',
      'payment.x',
      'pay_1',
      1,
      'SAR',
      'known_types_are_complete',
    ],
  ])('%s', async (_, type, paymentId, amount, currency, constraint) => {
    await expect(
      db.query(
        `INSERT INTO payment_events
           (event_id, type, occurred_at, payment_id, amount, currency, raw_body)
         VALUES ('evt_bad', $1, now(), $2, $3, $4, '')`,
        [type, paymentId, amount, currency],
      ),
    ).rejects.toMatchObject({ constraint });
  });
});
