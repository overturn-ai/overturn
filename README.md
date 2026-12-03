<p><picture><source media="(prefers-color-scheme: dark)" srcset="docs/assets/logo-dark.svg"><img src="docs/assets/logo.svg" alt="Overturn" width="320"></picture></p>

<p>
<a href="https://github.com/overturn-ai/overturn/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/overturn-ai/overturn/actions/workflows/ci.yml/badge.svg"></a>
<a href="https://www.npmjs.com/package/@overturn-ai/sdk"><img alt="npm" src="https://img.shields.io/npm/v/%40overturn-ai%2Fsdk?label=%40overturn-ai%2Fsdk"></a>
<a href="https://pypi.org/project/overturn/"><img alt="PyPI" src="https://img.shields.io/pypi/v/overturn?label=overturn%20(PyPI)"></a>
<a href="LICENSE"><img alt="Apache-2.0" src="https://img.shields.io/badge/license-Apache--2.0-black"></a>
<a href="https://overturn.run"><img alt="overturn.run" src="https://img.shields.io/badge/site-overturn.run-black"></a>
</p>

[Site](https://overturn.run) · [Docs](https://docs.overturn.run) · [Wiki](https://github.com/overturn-ai/overturn/wiki) · [Discussions](https://github.com/overturn-ai/overturn/discussions) · [Hosted app](https://app.overturn.run) · [Contributing](CONTRIBUTING.md)

**Every time a human fixes your agent, Overturn keeps it.**

You built the agent. Someone on your team reviews what it writes and fixes it before it goes out, and that fix disappears — into a ticket, a Slack thread, a merged diff. Overturn records the wrong output, the fix and the reason, turns each one into a regression case scored on the decision fields rather than the prose, and replays the whole set against a new model or prompt before you ship it. The SDK records; the GitHub Action blocks the pull request on a regression.

It is for teams where a wrong output is costly and a human already reviews it — claims, underwriting, healthcare admin, legal, fintech support. Insurance claims is the case study, not a gate: an adjuster changing a coverage decision or a reserve is the hardest version of the problem, so the reason picker ships with a claims pack. Open source, Apache-2.0, self-hosted on one Postgres down to the model calls.

![Record a run, correct a step, get a case, replay it against another model, read the report](docs/assets/loop.gif)

### See it catch one

[**PR #130**](https://github.com/overturn-ai/overturn/pull/130) is kept open and red on purpose. It is a one-file prompt change that reads like a tone improvement, and it quietly stops outage tickets being classified P0. The replies it produces are *better* prose than the ones it replaced; four cases a human had already approved come back with the wrong priority, and the gate blocks the merge.

That check needs no API key and no account — Postgres, the API and a deterministic model all come up inside the job. Fork this repo and it runs the same on your fork.

## 60-second quickstart

Needs Node 22, pnpm 10 and Postgres 16 with pgvector (`docker run -d -p 5432:5432 -e POSTGRES_PASSWORD=postgres pgvector/pgvector:pg16`).

```bash
git clone https://github.com/overturn-ai/overturn && cd overturn
pnpm install && pnpm build
cp .env.example .env                                  # DATABASE_URL -> your Postgres
pnpm db:migrate
pnpm bootstrap --email you@example.com                # prints OVERTURN_API_KEY=ov_live_... ; paste it into .env
pnpm --filter @overturn-ai/api start &                   # API on :4000 (magic links print here)
OVERTURN_API_URL=http://localhost:4000 pnpm --filter @overturn-ai/web start &   # UI on :3000
pnpm --filter @overturn-ai/example-ticket-triage fake-openai &   # deterministic model on :4010, so the loop runs offline
pnpm --filter @overturn-ai/example-ticket-triage seed    # the example agent triages 30 tickets -> 30 runs
pnpm --filter @overturn-ai/example-ticket-triage corrections   # 20 human corrections -> 20 cases
npx overturn replay --model fake/fake-triage-weak --prompt ticket-triage@v2 --format md
```

Open http://localhost:3000 to see the runs, click **Correct** on any model step, and watch the case appear. The last command replays all cases against a deliberately weaker model with a new prompt and prints regressions, still-wrong and fixed cases side by side with the human's correction. Without `OPENAI_API_KEY` the example runs on the deterministic fake model you started above, so the whole loop works offline — if the replay reports `ECONNREFUSED 127.0.0.1:4010` on every case, that server is not running; with keys on the server try `--model openai/gpt-4.1-mini` or `--model anthropic/claude-haiku-4-5`, and `--mode trajectory` to re-run whole trajectories through your agent.

## How it works

1. **Record.** `ov.wrapOpenAI(client)` turns every model call into a step; `ov.tool(name, fn, { sideEffect })` turns every tool call into a fingerprinted step. Batched, retried, never throws into your agent. OpenTelemetry GenAI traces work too.
2. **Correct, where the reviewer already works.** In your own product with `<CorrectButton>` + `ov.correctionHandler()` ([Next.js example](examples/next-review)), from your code with `ov.correct()`, via `POST /v1/corrections`, or from the Slack message each completed run posts. [`POST /v1/capture`](docs/capture.md) files a draft-versus-sent pair from any tool with no SDK. A [Zendesk app](packages/zendesk-app) does the same inside Zendesk and is in marketplace review.
3. **Auto-case.** Each correction freezes the step's exact input, the run's tool recordings and the expected answer as a regression case, scored on the decision fields of the answer, not its prose.
4. **Replay.** `overturn replay --model anthropic/claude-sonnet-4-5 --since 30d` re-runs the cases with every tool answered from the recording. Side-effect tools never execute. Comma-separate models for a case × model matrix.
5. **Report.** Regressions first, then still-wrong, then fixed, each with baseline, target and the human's correction.
6. **CI gate.** The [GitHub Action](packages/replay-action) comments the report on pull requests that touch prompts or agent code and fails on regressions.

Record in TypeScript (`@overturn-ai/sdk`), Python (`overturn`) or plain OpenTelemetry; the [quickstart](docs/quickstart.md) has the snippets.

## Self-hosting

One API (NestJS + Postgres 16 with pgvector), one web app, no Redis.

```bash
cp .env.example .env     # model keys for real replays; RESEND_API_KEY optional (links print in the API log without it)
docker compose up        # web on :3000, API on :4000
```

Sign in, create an API key in Settings, point the SDK at `http://localhost:4000`. Railway and the full variable list: [docs/self-hosting.md](docs/self-hosting.md).

## Docs

**Site: [overturn.run](https://overturn.run)** · **Docs: [docs.overturn.run](https://docs.overturn.run/docs/)** · [Capture API](docs/capture.md) · [SDK reference](docs/sdk.md) · [Quickstart](docs/quickstart.md) · [Fingerprint contract](docs/fingerprint.md) · [Self-hosting](docs/self-hosting.md) · [Decisions](docs/decisions.md)

## Bounties

Paused. No new bounties until the first install. Work already submitted against the open bounty issues is being reviewed and will be answered on the pull request.

## License

Apache-2.0
