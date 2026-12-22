# Notes

> **Status: built and tested, not deployed yet.** Google requires Saudi billing addresses to buy through its local
> reseller, whose sign-up only offered my personal account a form for companies. The deploy scripts are written but
> have not run on Google Cloud.

## What I checked, and how

- **Every line of the brief** maps to a test in [docs/CONTRACT.md](docs/CONTRACT.md). 117 tests run on each push,
  against a real PostgreSQL.
- **Real life:** events late, repeated, in any order, 20 copies at once, two events with one id, the connection
  cut during the insert, the database down.
- **The tests themselves:** I had the code broken on purpose in 22 ways. The tests now catch every one.
- **Two independent audits**, security and data, by AI agents that could not change the code. No high-severity
  problem. The medium ones were fixed or are explained below.
- **The production image**, from outside, with signed requests.

## One thing the AI agent got wrong

With 92 tests passing, the service could not start. The tests ran the TypeScript source, but the container runs the
compiled program, where NestJS could not tell which database class to inject. It showed when the built program was
started by hand to send the brief's example. A test now starts the built program. Four other mistakes are in
[docs/DECISIONS.md](docs/DECISIONS.md).

## Two choices you may question

- **A refund that arrives before anything else** gives 404 `payment_incomplete`: the amount is not known, and a 200
  would have to invent it. The refund is kept, and counts once another event arrives.
- **An unknown event type** gets 200 and is stored and logged. The brief says "today one of", and a 400 would make
  the provider retry an event that can never succeed.

## What I left out, and why

- **A key for reading payments:** the brief asks for an open service. With real payments I would add one.
- **A health endpoint:** the brief says two endpoints.
- **A stored status, a queue, a cache:** the state is worked out from a few rows, so nothing can get out of step.
- **Automatic deployment, staging, a standby database, alerts:** right for a real service, too much here.

## How it is deployed

`deploy/setup.sh` creates the resources once. `deploy/deploy.sh` builds the image, migrates the database, deploys
only if that worked, then checks the live address.

- **Region: Doha (`me-central1`)**, close to Saudi customers. Dammam is closer, but only opens to customers of
  Google's Saudi reseller.
- **Database: the smallest Cloud SQL**, in the same region and always on. Free hosted options sleep or pause.

## AI tools

Claude Code with Claude Opus 5.6 wrote the code, tests and documents, and ran the audits. I set the rules, reviewed
the plan and sent back what I disagreed with, such as an early design that answered `amount: null`.
