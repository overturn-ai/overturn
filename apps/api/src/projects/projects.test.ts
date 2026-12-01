import type { Project } from "@overturn-ai/shared";
import { SETTINGS_MASK } from "@overturn-ai/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { api, startTestApp, type TestContext } from "../test/harness";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await startTestApp();
});
afterAll(async () => {
  await ctx.close();
});

// Every field of commerceSettingsSchema defaults to null. Before projectPatchSchema carried
// .partial() for commerce, a PATCH of any one commerce field parsed the other three as null
// and silently wiped the webhook signing secrets — every later webhook then failed to verify.
describe("PATCH /v1/project commerce settings", () => {
  it("a partial commerce patch keeps the signing secrets it did not mention", async () => {
    const set = (
      await api<Project>(ctx, "PATCH", "/v1/project", {
        settings: {
          commerce: {
            stripeWebhookSecret: "whsec_stripe_value",
            ryeWebhookSecret: "rye_value",
            zincWebhookSecret: "zinc_value",
            maxUnitPriceCents: 100_000,
          },
        },
      })
    ).body;
    expect(set.settings.commerce.stripeWebhookSecret).toBe(SETTINGS_MASK);
    expect(set.settings.commerce.maxUnitPriceCents).toBe(100_000);

    const patched = (
      await api<Project>(ctx, "PATCH", "/v1/project", {
        settings: { commerce: { maxUnitPriceCents: 5_000 } },
      })
    ).body;

    expect(patched.settings.commerce.maxUnitPriceCents).toBe(5_000);
    expect(patched.settings.commerce.stripeWebhookSecret).toBe(SETTINGS_MASK);
    expect(patched.settings.commerce.ryeWebhookSecret).toBe(SETTINGS_MASK);
    expect(patched.settings.commerce.zincWebhookSecret).toBe(SETTINGS_MASK);
  });

  it("still clears a secret when the caller explicitly sends null", async () => {
    await api<Project>(ctx, "PATCH", "/v1/project", {
      settings: { commerce: { zincWebhookSecret: "zinc_value" } },
    });
    const cleared = (
      await api<Project>(ctx, "PATCH", "/v1/project", {
        settings: { commerce: { zincWebhookSecret: null } },
      })
    ).body;
    expect(cleared.settings.commerce.zincWebhookSecret).toBe(null);
  });
});
