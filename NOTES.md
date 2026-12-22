# Notes

> **Status: not deployed yet.** The Google Cloud project is waiting for a billing account.

## What I checked, and how

- **Every line of the brief** maps to a test in [docs/CONTRACT.md](docs/CONTRACT.md). 117 tests run on each push;
  the integration tests use a real PostgreSQL.
- **Real life:** events late, repeated, in any order, 20 copies at the same moment, two events with one id, the
  connection cut during the insert, the database down.
- **The tests themselves:** the code was broken on purpose in 22 ways, and the tests now catch every one.
- **Two independent audits** by separate AI agents that could not change the code, one for security and one for
  data. They found no high-severity problem. The medium ones were fixed, or are explained below.
- **The production image**, from outside, with signed requests (`deploy/smoke.sh`).

## One thing the AI agent got wrong

With 92 tests passing, the service could not start. The agent's tests ran the TypeScript source, but the
container runs the compiled program, where NestJS could not tell which class to inject for the database. It came
to light when the built program was started by hand to send the brief's example. The injection is now explicit,
and a test starts the built program. Four other mistakes are in [docs/DECISIONS.md](docs/DECISIONS.md).

## Two choices you may question

- **A refund that arrives before anything else** gives 404 with `payment_incomplete`. The amount is not known yet,
  and any 200 would have to invent it. The refund is kept, and counts as soon as another event arrives.
- **An unknown event type** gets 200 and is stored and logged. The brief says "today one of", and a 400 would make
  the provider retry an event that can never succeed.

## What I left out, and why

- **A key for reading payments.** The brief asks for an open service without accounts. With real payments I would
  add one, because payment ids can be guessed.
- **A health endpoint.** The brief says two endpoints. The smoke check proves more.
- **A stored status, a queue, a cache.** The state is worked out from a few rows on each read, so nothing can get
  out of step.
- **Automatic deployment, a staging copy, a standby database, alerts.** Worth having for a real service, too much
  for this one.

## How it is deployed

`deploy/setup.sh` creates the resources once. `deploy/deploy.sh` builds the image, runs the migration as a Cloud
Run job, deploys only if that worked, then checks the live address. Secrets are in Secret Manager.

- **Region: Doha (`me-central1`).** It is close to Saudi customers. Dammam is closer, but only opens to customers
  who buy through Google's Saudi reseller. The database is in the same region, so queries stay local.
- **Database: Cloud SQL**, the smallest PostgreSQL 18. It is always on, and is reached through Google's proxy
  instead of an open port. Free hosted options sleep or pause, and none is in the region.

## AI tools

Claude Code with Claude Opus 5.6 wrote the code, tests and documents, and ran the audits. I set the rules,
reviewed the plan, and sent back the parts I disagreed with, such as an early design that answered with
`amount: null`.
