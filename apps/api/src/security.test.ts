import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startTestApp, type TestContext } from "./test/harness";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await startTestApp();
});
afterAll(async () => {
  await ctx.close();
});

// The session cookie is SameSite=None in production, so a reflected Access-Control-Allow-Origin
// hands any website the signed-in user visits a credentialed, readable call to this API.
describe("CORS", () => {
  it("does not reflect an arbitrary origin", async () => {
    const res = await fetch(`${ctx.baseUrl}/v1/projects`, {
      method: "OPTIONS",
      headers: {
        origin: "https://evil.example",
        "access-control-request-method": "POST",
      },
    });
    expect(res.headers.get("access-control-allow-origin")).not.toBe("https://evil.example");
  });

  it("does not allow credentials to an arbitrary origin", async () => {
    const res = await fetch(`${ctx.baseUrl}/v1/projects`, {
      method: "OPTIONS",
      headers: {
        origin: "https://evil.example",
        "access-control-request-method": "POST",
      },
    });
    const allowsOrigin = res.headers.get("access-control-allow-origin") === "https://evil.example";
    const allowsCreds = res.headers.get("access-control-allow-credentials") === "true";
    expect(allowsOrigin && allowsCreds).toBe(false);
  });

  it("still allows the configured web app", async () => {
    const res = await fetch(`${ctx.baseUrl}/v1/projects`, {
      method: "OPTIONS",
      headers: {
        origin: "http://localhost:3000",
        "access-control-request-method": "GET",
      },
    });
    expect(res.headers.get("access-control-allow-origin")).toBe("http://localhost:3000");
    expect(res.headers.get("access-control-allow-credentials")).toBe("true");
  });
});

// A project API key is scoped to one project. Membership is organization-wide, so adding an
// owner from a key would let a Zendesk app or a CI runner take the whole organization.
describe("member management", () => {
  it("refuses to add a member when the caller is an API key, not a signed-in user", async () => {
    const res = await fetch(`${ctx.baseUrl}/v1/members`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${ctx.apiKey}`,
      },
      body: JSON.stringify({ email: "attacker@evil.example", role: "owner" }),
    });
    expect(res.status).toBe(403);
  });

  it("refuses to remove a member when the caller is an API key", async () => {
    const res = await fetch(`${ctx.baseUrl}/v1/members/00000000-0000-4000-8000-000000000000`, {
      method: "DELETE",
      headers: { authorization: `Bearer ${ctx.apiKey}` },
    });
    expect(res.status).toBe(403);
  });
});

// Membership is organization-wide. A project key that could read it would see every
// colleague's email across every sibling project.
describe("member listing", () => {
  it("refuses to list members to an API key", async () => {
    const res = await fetch(`${ctx.baseUrl}/v1/members`, {
      headers: { authorization: `Bearer ${ctx.apiKey}` },
    });
    expect(res.status).toBe(403);
  });
});
<<<<<<< HEAD

// The commerce webhooks are the only unauthenticated writes, so their 1MB ceiling has to hold
// for a request that declines to say how big it is.
describe("webhook body limit", () => {
  it("refuses a chunked request that declares no Content-Length", async () => {
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode("{}"));
        controller.close();
      },
    });
    const res = await fetch(`${ctx.baseUrl}/v1/commerce/webhooks/stripe`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
      // @ts-expect-error undici needs this for a streaming body
      duplex: "half",
    });
    expect(res.status).toBe(411);
  });

  it("still accepts a small declared body", async () => {
    const res = await fetch(`${ctx.baseUrl}/v1/commerce/webhooks/stripe`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ hello: "world" }),
    });
    expect(res.status).not.toBe(411);
    expect(res.status).not.toBe(413);
  });
});
=======
>>>>>>> origin/main
