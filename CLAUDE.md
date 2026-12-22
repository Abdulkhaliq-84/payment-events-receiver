# CLAUDE.md

Instructions for any coding agent working in this repository.

A NestJS + PostgreSQL service with two endpoints. It stores signed payment events and reports the
current state of each payment. The behaviour is in [docs/CONTRACT.md](docs/CONTRACT.md); the reasons
are in [docs/DECISIONS.md](docs/DECISIONS.md).

## Invariants: cite by number

1. **Signature first.** The HMAC is checked on the raw bytes, before anything parses them.
2. **200 means stored.** Answer 200 only after the event is committed. A database failure is a 5xx, so the provider retries.
3. **One event id, one row.** The primary key decides, never a read followed by a write.
4. **Arrival order never changes the answer.** State is derived from the stored events by one pure function.
5. **Money is an integer number of halalas.** No floats, no rounding.
6. **Never state what is not known.** No invented amount, no status outside the brief's five.
7. **Valid input never causes a 500.** Whatever validation accepts, PostgreSQL must accept.
8. **No secret, signature or request body in a log line.**
9. **Migrations run before the code that needs them**, as their own step, never at startup.

## Working rules

- Two endpoints. Nothing else: no health route, no accounts, no UI.
- A rule gets a unit test. An endpoint gets an integration test on a real PostgreSQL, never a fake.
- A bug fix starts with a test that fails for that bug. Never weaken or skip a test to get a green run.
- A skipped check is reported as skipped, never as passed.
- Read the current docs, defaults included, before calling a library or platform API.
- Every commit builds. Commit messages follow `type(scope): what changed`.
- A mistake made by an agent is written in `docs/DECISIONS.md` when it is found, with how it was found.

## Commands

`npm run gate` runs format, lint, types, build and every test. Integration tests need Docker.
