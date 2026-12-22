# Decision log

## D1. Store events, derive state on read

One append-only table, keyed by event id. A payment's state is computed from its events by a pure
function when it is read. There is no stored status, so there is nothing to lock, nothing to get out of
step, and a corrected rule applies to old payments at once.
**Cost:** each read loads the payment's events. A payment has a handful, found by index.

## D2. Evidence decides the status; timestamps do not

Following the allowed transitions (`created → paid | failed`, `paid → refunds`):

| Events, in any order and with any timestamps | State | Why |
|---|---|---|
| `failed` and `paid` | `paid` | A declined attempt followed by a successful one is common. The reverse, a paid payment failing, is not a transition the brief allows. Either way money was taken |
| a refund without `paid` | refunded, in part or in full | Only a paid payment can be refunded, so the refund proves the payment; `paid` is late or lost |
| `created` arriving last | whatever the others say | It adds nothing the others do not already imply |

"The newest `created_at` wins" was rejected. Provider clocks differ, timestamps tie, and a late `failed`
from an earlier attempt would hide a real payment.

`created_at` has one job: choosing between two events of the **same** type that disagree about the amount.
The event id breaks a tie, so the result is the same for every arrival order.

**One exception:** two different bodies with the same event id. An id names one event, so the first stored
stands and the conflict is logged. No rule could tell which is right.

## D3. Unknown event types get 200

The brief says "*today* one of", so the list will grow. A 400 would make the provider retry an event that
can never succeed, and some providers then switch the endpoint off. "Accepted" is true: the raw body is
stored, so the event can be used once its type is supported. It must still look like an event, so a
`type` that is not a dotted name is a 400.

Supporting such a type later takes a migration that fills its three columns from `raw_body` before the table's
check is extended to it.

## D4. Only a refund has arrived: 404 `payment_incomplete`

The first plan was `200` with `amount: null` and `partially_refunded`. Rejected, for two reasons: the brief
shows `amount` as a number, and the status would be a guess, since the refund may be the full amount. Every
other 200 would invent an amount. 404 is the only other answer the brief gives. The separate code says the
payment is known but cannot be described yet. The refund is stored and counts as soon as any other event arrives.

## D5. Refunds larger than the payment are reported as they are

Status `refunded`, `refunded_amount` the true sum, and a warning in the log. Capping the figure would hide
a real problem at the provider. Refusing the event would depend on arrival order. The warning is written when the
payment is read, because that is when its state is worked out.

## D6. Currencies are never added together

A refund in another currency is stored, left out of the sum, and logged as a warning. It still proves that the
payment was paid (D2).

## D7. Hosted PostgreSQL: Cloud SQL, with Neon as the fallback

| | Cloud SQL (smallest) | Neon free | Supabase free |
|---|---|---|---|
| Near Saudi Arabia | Doha, beside the service | Frankfurt at best | Mumbai at best |
| Unattended for two weeks | always on, no SLA at this size | sleeps after 5 minutes; stops at 100 compute-hours a month | pauses after a week without use |
| Access | IAM and a private socket | password over the internet | password over the internet |
| Cost | a few dollars for the period | free | free |

The service only knows `DATABASE_URL`, so moving to Neon changes a secret, not code.

## D8. No health endpoint

The brief says two endpoints and nothing else. Cloud Run checks that the port opens, and the deploy script
sends a real signed event and reads it back, which proves more.

## D9. Reading a payment needs no credentials

The brief asks for a service open to the internet, with no accounts, and gives `GET` only two answers: 200
and 404. So anyone who knows a payment id can read its status and amount. That is acceptable for this task's
test data. **With real payments it would not be:** ids like `pay_1042` can be guessed, so the read would sit
behind an API key or Cloud Run's own IAM check.

In the same way, the webhook secret is in this repository because the brief publishes it and asks for that exact
value on the deployed service. A real secret would be random and only ever in Secret Manager.

## Agent mistakes

Recorded when found.

| # | Mistake | How it was caught | Fix |
|---|---|---|---|
| 1 | The plan answered a refund-only payment with `amount: null` and a guessed status | The owner's review of the plan, checked against the brief's response shape | D4 |
| 2 | 92 tests passed, and so did 14 deliberate breakages, but `node dist/main.js` crashed at startup: `tsc` writes the type `pg.Pool` as `Object` in the metadata Nest injects from, while the test runner compiles it differently | Starting the built program by hand and sending the brief's example with curl | The pool is injected by name, and `test/startup.spec.ts` runs the built program |
| 3 | A refund in another currency was left out of the sum and then forgotten, so a payment that had been paid and refunded was reported as `failed` or `created` | The independent data audit, which compared the code with D2 | Any refund proves the payment; two tests |
| 4 | The tests missed a version that answered 200 after losing the event to a dropped connection, because "database down" only covered a refused one | The same audit, by breaking the code in ways the author had not thought of | A test cuts the connection during the insert, then retries |
| 5 | The web framework decompressed a gzip body before the signature was checked, so the HMAC was not over the raw body and an unsigned caller could get a 400 | The independent security audit, by sending compressed requests | The header is dropped before the body is read; a test sends gzip |
