# Overturn for Front

Captures what the AI drafted, what the agent sent, and why, as a replayable case.

## What it does

A Front plugin that sits in the conversation sidebar:

1. Detects a draft landing in the reply box and shows `Draft inserted · N words`.
2. Offers the reason picker (support or claims pack) with an optional note.
3. On send, POST /v1/capture with source: "front", externalId: "fr:<conversation id>".
4. Honours require_reason: a changed reply is blocked until there is a reason.
5. Never blocks the send — a failed capture logs and gets out of the way.

## Build

```bash
pnpm --filter @overturn-ai/front-plugin build
```

## Test

```bash
pnpm --filter @overturn-ai/front-plugin test
```

## License

Apache-2.0
