-- Up Migration

-- Every event the provider sent, once, exactly as it was signed. Never updated.
CREATE TABLE payment_events (
  event_id    text        PRIMARY KEY,
  type        text        NOT NULL,
  occurred_at timestamptz NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  payment_id  text,
  amount      bigint,
  currency    text,
  raw_body    bytea       NOT NULL,

  CONSTRAINT amount_is_positive   CHECK (amount > 0),
  CONSTRAINT currency_is_iso_code CHECK (currency ~ '^[A-Z]{3}$'),

  -- A type the service understands always carries the three columns its state is derived from.
  -- Any other type keeps them empty and lives in raw_body only.
  CONSTRAINT known_types_are_complete CHECK (
    CASE WHEN type IN ('payment.created', 'payment.paid', 'payment.failed', 'payment.refunded')
      THEN num_nonnulls(payment_id, amount, currency) = 3
      ELSE num_nonnulls(payment_id, amount, currency) = 0
    END
  )
);

CREATE INDEX payment_events_payment_id ON payment_events (payment_id) WHERE payment_id IS NOT NULL;

-- Down Migration

DROP TABLE payment_events;
