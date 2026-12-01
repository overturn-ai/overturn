# Mistakes

Date · what happened · where the fix landed. One line each.
2026-11-07 · Branched from local `main` 6 commits behind `origin/main`, which showed lint errors already fixed upstream · `CLAUDE.md` and `AGENTS.md`, Git section: fetch and branch from `origin/main`.
2026-11-16 · Wired marketing analytics for overturn.run being served from this repo; it is a Framer page at www.overturn.run that mounts `framer/landing.js`, and the docs are on docs.overturn.run. The first version would have sent nothing in production · `CLAUDE.md` and `AGENTS.md`, Stack section: where each site is served from
2026-11-16 · Called the commerce pack done on green vitest runs; adding `moneyAtRiskCents` and `currency` to the gate type left two untouched `report.test.ts` fixtures red in `tsc`, which the judge caught twice · `CLAUDE.md` and `AGENTS.md`, Stack section: typecheck per package after widening a shared type.
- 2026-11-30 — Passed a boolean-returning predicate as `@fastify/cors`'s `origin`; it takes `(origin, callback)`, so every CORS request hung for 30s and the whole API suite timed out. A plugin option that accepts a function has a signature — read it rather than assuming a predicate. The array form is what this needed.
- 2026-11-30 — A test asserted the vulnerability: `ingest.test.ts` checked that a preflight from `https://app.overturn.run` was allowed, which only ever passed because CORS reflected every origin. Green tests were evidence the hole was open. When a fix breaks a test, check whether the test was encoding the bug before changing the fix.
