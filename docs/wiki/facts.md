# Facts: Overturn

What agents may state about Overturn in anything a customer, prospect or the public reads: email, texts, posts, site copy, replies. If a claim is not under Can say, do not make it. Leave it out or ask Shireen. Every line names where it comes from. Change this file by PR only.

Last reviewed: 2026-11-15. Drafted from what the repo already states; Shireen approves by merging.

This repo is public. Nothing here may name a customer, a design partner or a price.

## Can say
- Every time a human fixes your agent, Overturn keeps it: it records the wrong output, the fix and the reason, turns each one into a regression case scored on decision fields, and replays the set before the next model or prompt ships. (README.md)
- It is for engineering teams that built their own agent and have people reviewing its output. The SDK/API and the GitHub Action replay are how you install it. (README.md, docs/decisions.md 2026-11-21)
- It works in Zendesk today. Salesforce Service Cloud is next and is not shipped. (README.md)
- Open source under Apache-2.0. Self-hosted on one Postgres. (README.md)
- Site overturn.run, docs docs.overturn.run, hosted app app.overturn.run. (README.md, CLAUDE.md)
- SDKs: `@overturn-ai/sdk` on npm and `overturn` on PyPI. CLI: `npx overturn`. (README.md)
- Neutral across vendors: it works whether Zendesk, Salesforce or your own agent wrote the draft. (README.md)
- Each correction becomes a regression case, scored on the decision fields of the answer and not its prose. (README.md)
- Insurance claims is the case study, not a requirement. The same loop runs for customer support, billing, field service and compliance review. (README.md)

## Cannot say
- Any count of customers, installs, corrections captured or revenue.
- Any customer or design-partner name, logo or quote.
- A price or a plan.
- That Salesforce, Front or any help desk other than Zendesk is supported today.
- A number for how much Overturn improves accuracy or cuts review time.
- That Overturn is better at evals than Braintrust, LangSmith, Langfuse or the others. We integrate and export; we do not compete on that.
- "AI QA for support teams", or anything that pitches a support lead or an ops buyer rather than the engineering team that owns the agent. Dropped 2026-11-21.
- That training a customer-owned model is part of the product. It is off the site, the listing, outbound and the roadmap until replay has a paying user.

## Not confirmed: do not say until Shireen moves it up
- Whether training a customer-owned model is available now or only planned.
- Which eval and observability tools Overturn exports to today.
- Whether the hosted app is open to anyone or invite only.
