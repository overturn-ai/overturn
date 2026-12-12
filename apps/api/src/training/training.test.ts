import { createServer } from "node:http";
import type { CorrectionResult, IngestPayload, ModelDeployPlan, TrainedModel } from "@overturn-ai/shared";
import { v7 as uuidv7 } from "uuid";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { echoModel, startFakeOpenAI } from "../test/fake-openai";
import { api, startTestApp, type TestContext } from "../test/harness";
import { TrainingService } from "./training.service";

let ctx: TestContext;
let fake: Awaited<ReturnType<typeof startFakeOpenAI>>;
let training: TrainingService;

beforeAll(async () => {
  fake = await startFakeOpenAI();
  process.env.FAKE_OPENAI_URL = fake.url;
  process.env.TOGETHER_API_KEY = "fake-together-key";
  process.env.TOGETHER_BASE_URL = fake.url;
  process.env.TOGETHER_PROJECT_ID = "proj_fake";
  process.env.LOCAL_MODEL_BASE_URL = fake.url;
  ctx = await startTestApp();
  training = ctx.app.get(TrainingService);
});
afterAll(async () => {
  await ctx.close();
  await fake.close();
});

/**
 * POST /v1/models already drives the run to the end in the background (jobs are off in tests), so
 * wait for that one. A second runToCompletion races it: it stops at whatever in-between status the
 * background driver just wrote ("trained" while it deploys) and the test sees that.
 */
async function settled(id: string): Promise<TrainedModel> {
  for (let i = 0; i < 2000; i++) {
    const m = await api<TrainedModel>(ctx, "GET", `/v1/models/${id}`);
    if (["passed", "failed", "promoted", "retired"].includes(m.body.status)) return m.body;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error(`model ${id} never settled`);
}

async function recordRun(externalId: string, decision: Record<string, unknown>, agent: string) {
  const runId = uuidv7();
  const t0 = new Date().toISOString();
  const payload: IngestPayload = {
    v: 1,
    runs: [
      {
        id: runId,
        agent,
        externalId,
        status: "completed",
        input: { id: externalId },
        output: decision,
        startedAt: t0,
        endedAt: t0,
      },
    ],
    steps: [
      {
        id: uuidv7(),
        runId,
        seq: 0,
        kind: "llm_call",
        name: "chat.completions",
        model: "fake-triage-v1",
        provider: "openai",
        input: {
          messages: [
            { role: "system", content: "triage" },
            { role: "user", content: JSON.stringify({ id: externalId, body: `ticket ${externalId}` }) },
          ],
        },
        params: { temperature: 0 },
        output: { message: { role: "assistant", content: JSON.stringify(decision) }, finish_reason: "stop" },
        startedAt: t0,
      },
    ],
  };
  const res = await api(ctx, "POST", "/v1/ingest", payload);
  expect(res.status).toBe(202);
  return runId;
}

describe("train and gate", () => {
  it("refuses to train on too few corrections and points at corrections-in-the-prompt", async () => {
    const r = await recordRun("TR-0", { priority: "P1" }, "tiny-agent");
    await api(ctx, "POST", "/v1/corrections", { runId: r, kind: "approve" });
    const res = await api<{ message: string }>(ctx, "POST", "/v1/models", {
      baseModel: "meta-llama/Meta-Llama-3.1-8B-Instruct-Reference",
      filter: { agent: "tiny-agent" },
    });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/under the 50 needed/);
    expect(res.body.message).toMatch(/--examples 5/);
  });

  it("exports, fine-tunes, gates against the suite, and only a human promotes", async () => {
    // 6 approved runs; the fake fine-tune's output model echoes P1, so every approve case passes
    for (let i = 0; i < 6; i++) {
      const r = await recordRun(`TR-${i + 1}`, { priority: "P1" }, "train-agent");
      await api<CorrectionResult>(ctx, "POST", "/v1/corrections", { runId: r, kind: "approve" });
    }
    const name = echoModel({ priority: "P1" }).slice("fake/".length); // echo-<b64>: the fake serves it back
    const created = await api<TrainedModel>(ctx, "POST", "/v1/models", {
      baseModel: "meta-llama/Meta-Llama-3.1-8B-Instruct-Reference",
      filter: { agent: "train-agent" },
      epochs: 2,
      minRows: 5,
      name,
    });
    expect(created.status).toBe(201);
    expect(created.body.status).toBe("exporting");
    expect(created.body.datasetStats!.rows).toBe(6);

    const done = await settled(created.body.id);
    expect(done.status).toBe("passed");
    expect(done.providerJobId).toBe("ft-fake-1");
    expect(done.outputName).toContain(name);
    expect(done.servedAs).toBe(`together/${done.outputName}`);
    expect(done.gate).toMatchObject({ pass: true, regressions: 0, newPaths: 0, passRate: 1 });
    expect(done.gate!.replayJobId).toBeTruthy();
    // the weights got a dedicated endpoint before the gate: base model on the cheapest certified
    // config, the LoRA attached as an adapter, provisioning polled until ready
    expect(done.serving).toMatchObject({
      provider: "together",
      projectId: "proj_fake",
      endpointId: "ep_fake_1",
      deploymentId: "dep_fake_1",
      adapterId: "dad_fake_1",
      model: "projects/proj_fake/models/model_base",
      config: "projects/proj_public/configs/cfg_1gpu",
      state: "DEPLOYMENT_STATE_READY",
      replicas: 1,
    });
    const dep = fake.calls.find((c) => c.deployment) as { deployment: Record<string, unknown> };
    expect(dep.deployment).toMatchObject({
      autoscaling: { minReplicas: 1, maxReplicas: 1 },
      inactiveTimeout: 60,
    });
    expect(
      (fake.calls.find((c) => c.adapter) as { adapter: { adapterModelId: string } }).adapter.adapterModelId,
    ).toBe(`model_${name}`);
    // a dry run plans without creating anything
    const plan = await api<ModelDeployPlan>(ctx, "POST", `/v1/models/${done.id}/deploy`, { dryRun: true });
    expect(plan.status).toBe(200);
    expect(plan.body).toMatchObject({
      dryRun: true,
      adapter: true,
      config: "projects/proj_public/configs/cfg_1gpu",
    });
    expect(plan.body.hardware).toContainEqual({ key: "gpu_count", value: "1" });
    // the upload carried the dataset and the fine-tune request was LoRA SFT
    const ft = fake.calls.find((c) => c.fineTune) as { fineTune: Record<string, unknown> };
    expect(ft.fineTune.model).toBe("meta-llama/Meta-Llama-3.1-8B-Instruct-Reference");
    expect(ft.fineTune.n_epochs).toBe(2);
    expect((ft.fineTune.training_type as { type: string }).type).toBe("Lora");

    // nothing is promoted by itself
    const listed = await api<TrainedModel[]>(ctx, "GET", "/v1/models");
    expect(listed.body.map((m) => m.status)).toContain("passed");
    const project = await api<{ settings: { promotedModel: string | null } }>(ctx, "GET", "/v1/project");
    expect(project.body.settings.promotedModel).toBeNull();

    // shadow mode: live runs get answered by the candidate; agreement is known at once
    await api(ctx, "PATCH", `/v1/models/${done.id}`, { shadow: true });
    await new Promise((r) => setTimeout(r, 20));
    const live = await recordRun("LIVE-1", { priority: "P1" }, "train-agent");
    const live2 = await recordRun("LIVE-2", { priority: "P3" }, "train-agent");
    expect(await training.shadowSweep()).toBe(2);
    let m = await api<TrainedModel>(ctx, "GET", `/v1/models/${done.id}`);
    expect(m.body.shadowStats).toMatchObject({ runs: 2, agreesWithProduction: 1, scored: 0 });
    // a human corrects the one it disagreed on — to what the shadow said
    await api(ctx, "POST", "/v1/corrections", {
      runId: live2,
      kind: "edit",
      correctedOutput: { priority: "P1" },
    });
    await api(ctx, "POST", "/v1/corrections", { runId: live, kind: "approve" });
    expect(await training.shadowScoreSweep()).toBe(2);
    m = await api<TrainedModel>(ctx, "GET", `/v1/models/${done.id}`);
    expect(m.body.shadowStats).toMatchObject({ scored: 2, passed: 2, passRate: 1 });

    // promote: a human's click
    const promoted = await api<TrainedModel>(ctx, "POST", `/v1/models/${done.id}/promote`);
    expect(promoted.body.status).toBe("promoted");
    const after = await api<{ settings: { promotedModel: string | null } }>(ctx, "GET", "/v1/project");
    expect(after.body.settings.promotedModel).toBe(done.servedAs);
    const retired = await api<TrainedModel>(ctx, "POST", `/v1/models/${done.id}/retire`);
    expect(retired.body.status).toBe("retired");
    // retiring tears the endpoint down (that is the bill)
    expect(fake.calls.find((c) => c.deleteEndpoint === "ep_fake_1")).toBeTruthy();
    expect(retired.body.serving?.state).toBe("DEPLOYMENT_STATE_STOPPED");
    const cleared = await api<{ settings: { promotedModel: string | null } }>(ctx, "GET", "/v1/project");
    expect(cleared.body.settings.promotedModel).toBeNull();
  });

  it("a failed gate cannot be promoted", async () => {
    for (let i = 0; i < 5; i++) {
      const r = await recordRun(`BAD-${i}`, { priority: "P1" }, "bad-agent");
      await api(ctx, "POST", "/v1/corrections", { runId: r, kind: "approve" });
    }
    const name = echoModel({ priority: "P3" }).slice("fake/".length);
    const created = await api<TrainedModel>(ctx, "POST", "/v1/models", {
      baseModel: "meta-llama/Meta-Llama-3.1-8B-Instruct-Reference",
      filter: { agent: "bad-agent" },
      minRows: 5,
      name,
    });
    const done = await settled(created.body.id);
    expect(done.status).toBe("failed");
    expect(done.gate!.regressions).toBe(5);
    const res = await api<{ message: string }>(ctx, "POST", `/v1/models/${done.id}/promote`);
    expect(res.status).toBe(400);
  });

  it("continuous retraining (opt-in): enough new corrections → train, gate, shadow, notify; never promote", async () => {
    // a webhook that records what the team would see in Slack
    const received: Array<{ text: string }> = [];
    const hook = createServer((req, res) => {
      let body = "";
      req.on("data", (c) => {
        body += c;
      });
      req.on("end", () => {
        received.push(JSON.parse(body));
        res.writeHead(200).end("ok");
      });
    });
    await new Promise<void>((r) => hook.listen(0, "127.0.0.1", r));
    const addr = hook.address();
    const hookUrl = `http://127.0.0.1:${typeof addr === "object" && addr ? addr.port : 0}/hook`;
    try {
      const name = echoModel({ priority: "P1" }).slice("fake/".length);
      await api(ctx, "PATCH", "/v1/project", {
        settings: {
          reviewWebhookUrl: hookUrl,
          retrain: { enabled: true, baseModel: `meta-llama/${name}`, minNewRows: 4, agent: "auto-agent" },
        },
      });
      // three corrections: under the threshold, nothing happens
      for (let i = 0; i < 3; i++) {
        const r = await recordRun(`AUTO-${i}`, { priority: "P1" }, "auto-agent");
        await api(ctx, "POST", "/v1/corrections", { runId: r, kind: "approve" });
      }
      expect(await training.retrainSweep()).toEqual([]);
      // the fourth crosses it
      const r4 = await recordRun("AUTO-3", { priority: "P1" }, "auto-agent");
      await api(ctx, "POST", "/v1/corrections", { runId: r4, kind: "approve" });
      const started = await training.retrainSweep();
      expect(started).toHaveLength(1);
      const m0 = await api<TrainedModel>(ctx, "GET", `/v1/models/${started[0]}`);
      expect(m0.body).toMatchObject({
        trigger: "auto",
        status: "exporting",
        baseModel: `meta-llama/${name}`,
      });
      expect(m0.body.name).toMatch(/^auto-\d{8}-/);
      expect(received.at(-1)?.text).toContain("Retraining");
      // nothing else starts while one is in flight
      expect(await training.retrainSweep()).toEqual([]);

      const done = await training.runToCompletion(started[0]!, 10);
      expect(done.error).toBeNull();
      expect(done.status).toBe("passed");
      expect(done.shadow).toBe(true); // shadowOnPass
      expect(received.at(-1)?.text).toContain("passed the gate");
      expect(received.at(-1)?.text).toContain("Shadow mode is on");
      const project = await api<{ settings: { promotedModel: string | null } }>(ctx, "GET", "/v1/project");
      expect(project.body.settings.promotedModel).toBeNull();
      // the rows that trained this model do not count again
      expect(await training.retrainSweep()).toEqual([]);
    } finally {
      hook.close();
      await api(ctx, "PATCH", "/v1/project", {
        settings: { reviewWebhookUrl: null, retrain: { enabled: false } },
      });
    }
  });

  it("registers weights trained elsewhere and gates them like any other model", async () => {
    for (let i = 0; i < 3; i++) {
      const r = await recordRun(`EXT-${i}`, { priority: "P1" }, "ext-agent");
      await api(ctx, "POST", "/v1/corrections", { runId: r, kind: "approve" });
    }
    const servedAs = `local/${echoModel({ priority: "P1" }).slice("fake/".length)}`;
    const res = await api<TrainedModel>(ctx, "POST", "/v1/models/register", {
      baseModel: "Qwen/Qwen2.5-7B-Instruct",
      servedAs,
      filter: { agent: "ext-agent" },
      name: "mine",
    });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      name: "mine",
      provider: "local",
      status: "passed",
      servedAs,
      trigger: "manual",
    });
    expect(res.body.gate).toMatchObject({ pass: true, regressions: 0 });
    expect(res.body.datasetStats?.rows).toBe(3);
    const promoted = await api<TrainedModel>(ctx, "POST", `/v1/models/${res.body.id}/promote`);
    expect(promoted.body.status).toBe("promoted");
    await api(ctx, "POST", `/v1/models/${res.body.id}/retire`);
    const bad = await api<{ message: string }>(ctx, "POST", "/v1/models/register", {
      baseModel: "x",
      servedAs: "nowhere/model",
    });
    expect(bad.status).toBe(400);
  });
});
