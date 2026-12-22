# Contract

## `POST /webhooks/payments`

Checks run in this order; the first that fails gives the answer.

| Step | Fails with |
|---|---|
| Body is at most 256 KiB | 413 |
| `X-Signature` equals the lowercase hex HMAC-SHA256 of the raw body, keyed with `WEBHOOK_SECRET` | 401 |
| Body is valid UTF-8 JSON and a valid event (below) | 400, naming the wrong fields; also logged |
| Event is committed to PostgreSQL | 5xx, so the provider retries |
| Otherwise | **200** `{"received":true}` |

The `Content-Type` and `Content-Encoding` headers are ignored: the signature proves who sent the bytes, and
a compressed body is not JSON.

**A valid event**

| Field | Rule |
|---|---|
| `id` | 1–255 printable ASCII characters, no spaces |
| `type` | a dotted name such as `payment.paid`, at most 100 characters |
| `created_at` | a real date and time as in the brief, with `Z` or an offset like `+03:00`, from 1970 on; read to the millisecond |
| `data` | an object |

For the four types the brief lists, `data` also needs:

| Field | Rule |
|---|---|
| `payment_id` | same rule as `id` |
| `amount` | a whole number of halalas, from 1 to 10^12; not a string |
| `currency` | three capital letters |

Extra fields are allowed and ignored.

- **A type we do not know yet** (`payment.disputed`) is stored, logged and answered 200. It never changes a payment's state.
- **The same `id` again** is answered 200 and changes nothing. If a field above differs, the first one stored stands and a warning is logged.

## `GET /payments/{payment_id}`

**200**

```json
{ "payment_id": "pay_1042", "status": "paid", "amount": 15075, "refunded_amount": 0, "currency": "SAR" }
```

**404** with one of two `error` codes:

| `error` | Meaning |
|---|---|
| `payment_not_found` | no event of a known type names this payment |
| `payment_incomplete` | only refunds have arrived, so the payment's amount is not known yet |

A path that is not valid URL encoding, such as `/payments/%zz`, gets the web framework's own 400.

**How the state is derived**, from every stored event of the payment, whatever order they arrived in:

1. **Amount and currency** come from the `paid` event; without one, from `created`; without that, from `failed`.
   If there are several of that type, the latest `created_at` wins, then the highest event `id`.
2. **`refunded_amount`** is the sum of the refunds in that currency.
3. **Status**, first match:

| Condition | `status` |
|---|---|
| refunds ≥ amount | `refunded` |
| refunds > 0 | `partially_refunded` |
| a `paid` event exists, or a refund in another currency | `paid` |
| a `failed` event exists | `failed` |
| otherwise | `created` |

## Where each requirement is proved

| The brief says | Test |
|---|---|
| `POST` stores one JSON event | `payments.spec`: accepts the brief's example |
| Signature over the raw body; its example matches | `signature.spec`; `payments.spec`: signs the bytes as sent |
| 200, 401, 400 | `payments.spec`: `POST /webhooks/payments` |
| `amount` in halalas | `payment-event.spec`: fractions and strings are refused |
| `GET` returns this exact shape, or 404 | `payments.spec`: `GET /payments/{payment_id}` |
| The five statuses and their transitions | `payment-state.spec`: the lifecycle in the brief |
| Refunded in one part or several | `payment-state.spec`: until the refunds add up |
| Provider and network behave as in real life | `payments.spec`: late, repeated, simultaneous and conflicting events, database down |
| The deployed program is the tested one | `startup.spec`: runs the build |
