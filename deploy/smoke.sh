#!/usr/bin/env bash
# Checks a running service from outside: ./deploy/smoke.sh https://the-service.run.app
# Each run writes one new test payment, named pay_smoke_*.
set -euo pipefail

url="${1:?usage: smoke.sh <service url>}"
secret="${WEBHOOK_SECRET:-whsec_wathba_task}"
run="$(date +%s)_$$"
payment="pay_smoke_$run"

event() { # name, type, amount
  printf '{"id":"evt_smoke_%s_%s","type":"payment.%s","created_at":"2026-12-22T10:15:30.000Z","data":{"payment_id":"%s","amount":%s,"currency":"SAR"}}' \
    "$run" "$1" "$2" "$payment" "$3"
}
sign() { printf %s "$1" | openssl dgst -sha256 -hmac "$secret" -hex | awk '{print $NF}'; }
post() { # body, signature
  curl -sS -m 30 -o /dev/null -w '%{http_code}' "$url/webhooks/payments" \
    -H 'Content-Type: application/json' -H "X-Signature: $2" --data-binary "$1"
}
expect() { # what, expected, actual
  if [ "$2" = "$3" ]; then echo "ok    $1"; else echo "FAIL  $1: expected $2, got $3"; exit 1; fi
}

refund="$(event refund refunded 5000)"
paid="$(event paid paid 15075)"

expect 'unknown payment is 404' 404 "$(curl -sS -m 30 -o /dev/null -w '%{http_code}' "$url/payments/$payment")"
expect 'wrong signature is 401' 401 "$(post "$paid" wrong)"
expect 'signed non-event is 400' 400 "$(post '{}' "$(sign '{}')")"
expect 'refund before payment is 200' 200 "$(post "$refund" "$(sign "$refund")")"
expect 'the same refund again is 200' 200 "$(post "$refund" "$(sign "$refund")")"
expect 'payment arriving late is 200' 200 "$(post "$paid" "$(sign "$paid")")"
expect 'state is right' \
  "{\"payment_id\":\"$payment\",\"status\":\"partially_refunded\",\"amount\":15075,\"refunded_amount\":5000,\"currency\":\"SAR\"}" \
  "$(curl -sS -m 30 "$url/payments/$payment")"
