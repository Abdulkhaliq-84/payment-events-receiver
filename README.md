# Payment events receiver

Receives signed events from a payment provider and tells the current state of each payment, even when events
arrive late, twice, or out of order. NestJS, PostgreSQL, Google Cloud Run.

| Endpoint | What it does |
|---|---|
| `POST /webhooks/payments` | Checks the signature, checks the event, stores it once |
| `GET /payments/{payment_id}` | Works out the payment's state from its stored events |

- [NOTES.md](NOTES.md): what was checked, what was left out, how it is deployed
- [docs/CONTRACT.md](docs/CONTRACT.md): the exact rules, and the test that proves each one
- [docs/DECISIONS.md](docs/DECISIONS.md): why it works this way

## Run it on a laptop

You need Docker. This builds the production image, creates the database and starts the service on port 8080:

```bash
docker compose --profile app up --build
```

In another terminal, send the brief's example and read the payment back:

```bash
curl -i localhost:8080/webhooks/payments \
  -H 'X-Signature: 0142d8b8810ca47918050fe4f98fcac7c5bf19ba7722431408350aa0f80f19c2' \
  -d '{"id":"evt_0001","type":"payment.created","created_at":"2026-12-22T10:15:30.000Z","data":{"payment_id":"pay_1042","amount":15075,"currency":"SAR"}}'

curl localhost:8080/payments/pay_1042
```

`./deploy/smoke.sh http://localhost:8080` goes further: it signs its own events and sends them late and twice.

Stop it, and delete its data, with `docker compose --profile app down --volumes`.

## Run the tests

You need Node.js 24 and Docker. The integration tests start their own PostgreSQL 18 and remove it afterwards.

```bash
npm ci
npm test
```

`npm run gate` adds the format, lint and type checks. It is what CI runs.

## Work on the code

```bash
npm ci
cp .env.example .env
docker compose up -d --wait db
set -a; source .env; set +a
npm run migrate
npm run start:dev
```

## Deploy it

You need the [gcloud CLI](https://cloud.google.com/sdk/docs/install), signed in, and a project with billing on.

```bash
export PROJECT=your-project-id
./deploy/setup.sh    # once: database, secrets, permissions. Starts costing money.
./deploy/deploy.sh   # every release: build, migrate, deploy, check the live address
```

The region is `me-central1` (Doha) unless you set `REGION`.

**Go back** to an earlier revision:

```bash
gcloud run revisions list --service payment-events-receiver --region me-central1 --project "$PROJECT"
gcloud run services update-traffic payment-events-receiver --region me-central1 --project "$PROJECT" \
  --to-revisions REVISION_NAME=100
```

After going back, send traffic to new releases again with `--to-latest` in place of `--to-revisions`.

**Remove everything**, database included, by deleting the project: `gcloud projects delete "$PROJECT"`.
