// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

/**
 * Regression: the sidebar iframe loads the Zendesk App Framework SDK
 * (zaf_sdk.min.js, see app/assets/iframe.html), which exposes
 * `window.ZAFClient` -- not `window.IntercomClient`. The adapter must
 * initialize through `window.ZAFClient.init()`; calling a host-specific global
 * the iframe never loads throws before draft detection can start and the
 * sidebar dies.
 *
 * This test provides only `window.ZAFClient` and asserts the adapter actually
 * initializes and reaches `metadata()`. With the old
 * `window.IntercomClient.init()` call, that global is undefined, `init()`
 * throws, and `metadata()` is never called -- so the test fails without the fix.
 */
describe("intercom-app adapter initialization", () => {
  it("initializes via window.ZAFClient and reaches metadata()", async () => {
    const calls: string[] = [];
    const fakeClient = {
      metadata: async () => {
        calls.push("metadata");
        return { settings: {} };
      },
      on: () => calls.push("on"),
      get: async () => ({}),
      invoke: async () => ({}),
      context: async () => ({}),
      request: async () => ({}),
    };
    const init = () => {
      calls.push("init");
      return fakeClient;
    };

    (window as unknown as Record<string, unknown>).ZAFClient = { init };
    document.body.innerHTML = '<div id="app"></div>';

    // main.ts runs `void main()` on import.
    await import("./main");
    // Let the async main() run at least through init() + metadata().
    await new Promise((r) => setTimeout(r, 20));

    expect(calls).toContain("init");
    expect(calls).toContain("metadata");
  });
});
