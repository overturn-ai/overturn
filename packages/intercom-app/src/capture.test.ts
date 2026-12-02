import { describe, it, expect } from "vitest";
import {
  createDraftDetector,
  decideOnSend,
  settingsFrom,
  statusLine,
  quickReasons,
  contextFrom,
  stripHtml,
  type AppSettings,
  type ConversationSnapshot,
  type DraftState,
} from "./capture";

const settings: AppSettings = {
  baseUrl: "https://api.overturn.run",
  agent: "support-reply",
  requireReason: true,
  captureInternalNotes: false,
  minDraftChars: 80,
  reasonPack: "support",
};

const conversation: ConversationSnapshot = {
  id: "cnv_123",
  subject: "Order question",
  requesterEmail: "dana@example.com",
  requesterName: "Dana",
  messages: [
    {
      id: "m1",
      body: "Hi, I ordered a widget but it never arrived.",
      type: "reply",
      authorName: "Dana",
      authorEmail: "dana@example.com",
      isAgent: false,
      createdAt: "2026-12-01T10:00:00Z",
    },
    {
      id: "m2",
      body: "Internal: check tracking first",
      type: "note",
      authorName: "Ray",
      authorEmail: "ray@company.com",
      isAgent: true,
      createdAt: "2026-12-01T10:05:00Z",
    },
  ],
  url: "https://front.com/conversations/cnv_123",
};

const draft: DraftState = {
  text: "Hi Dana, your widget is on its way. Tracking: 1Z999AA10123456789.",
  origin: "inserted",
  at: Date.now() - 30000,
};

describe("settingsFrom", () => {
  it("returns defaults for empty input", () => {
    const s = settingsFrom({});
    expect(s.baseUrl).toBe("https://api.overturn.run");
    expect(s.agent).toBe("support-reply");
    expect(s.requireReason).toBe(true);
    expect(s.reasonPack).toBe("support");
  });

  it("parses custom values", () => {
    const s = settingsFrom({
      overturn_base_url: "https://custom.example.com/",
      agent: "claims-reply",
      require_reason: "false",
      reason_pack: "claims",
      min_draft_chars: "200",
    });
    expect(s.baseUrl).toBe("https://custom.example.com");
    expect(s.agent).toBe("claims-reply");
    expect(s.requireReason).toBe(false);
    expect(s.reasonPack).toBe("claims");
    expect(s.minDraftChars).toBe(200);
  });
});

describe("createDraftDetector", () => {
  it("detects a draft on first sight when long enough", () => {
    const d = createDraftDetector({ minDraftChars: 80 });
    const text = "A".repeat(100);
    const result = d.onComposer(text);
    expect(result).not.toBeNull();
    expect(result!.origin).toBe("preloaded");
    expect(result!.text).toBe(text);
  });

  it("detects a draft on a jump", () => {
    const d = createDraftDetector({ minDraftChars: 80 });
    d.onComposer("Hi");
    const text = "Hi " + "A".repeat(100);
    const result = d.onComposer(text, Date.now() + 2000);
    expect(result).not.toBeNull();
    expect(result!.origin).toBe("inserted");
  });

  it("does not detect short text", () => {
    const d = createDraftDetector({ minDraftChars: 80 });
    const result = d.onComposer("Hi there");
    expect(result).toBeNull();
  });

  it("only detects once", () => {
    const d = createDraftDetector({ minDraftChars: 80 });
    const text = "A".repeat(100);
    d.onComposer(text);
    const second = d.onComposer(text + " more");
    expect(second).toBeNull();
  });
});

describe("decideOnSend", () => {
  it("skips when no draft", () => {
    const result = decideOnSend({
      conversation,
      draft: null,
      send: { text: "Hello", type: "reply" },
      reasonCode: null,
      reason: "",
      actor: "ray@company.com",
      settings,
    });
    expect(result.action).toBe("skip");
    if (result.action === "skip") expect(result.why).toBe("no-draft");
  });

  it("skips empty send", () => {
    const result = decideOnSend({
      conversation,
      draft,
      send: { text: "   ", type: "reply" },
      reasonCode: null,
      reason: "",
      actor: "ray@company.com",
      settings,
    });
    expect(result.action).toBe("skip");
    if (result.action === "skip") expect(result.why).toBe("empty");
  });

  it("skips internal note when not capturing notes", () => {
    const result = decideOnSend({
      conversation,
      draft,
      send: { text: "Internal note", type: "note" },
      reasonCode: null,
      reason: "",
      actor: "ray@company.com",
      settings,
    });
    expect(result.action).toBe("skip");
    if (result.action === "skip") expect(result.why).toBe("internal-note");
  });

  it("captures when sent as drafted", () => {
    const result = decideOnSend({
      conversation,
      draft,
      send: { text: draft.text, type: "reply" },
      reasonCode: null,
      reason: "",
      actor: "ray@company.com",
      settings,
    });
    expect(result.action).toBe("capture");
    if (result.action === "capture") {
      expect(result.body.source).toBe("intercom");
      expect(result.body.externalId).toBe("ic:cnv_123");
      expect(result.body.agent).toBe("support-reply");
      expect(result.body.actor).toBe("ray@company.com");
      expect(result.body.subject).toBe("Order question");
      expect(result.body.context).toHaveLength(2);
      expect(result.body.draft.text).toBe(draft.text);
      expect(result.body.sent.text).toBe(draft.text);
      expect(result.changed).toBe(false);
    }
  });

  it("requires reason when changed and requireReason is on", () => {
    const result = decideOnSend({
      conversation,
      draft,
      send: { text: "Completely different text that is long enough to be different.", type: "reply" },
      reasonCode: null,
      reason: "",
      actor: "ray@company.com",
      settings,
    });
    expect(result.action).toBe("need-reason");
  });

  it("captures when changed with reason", () => {
    const result = decideOnSend({
      conversation,
      draft,
      send: { text: "Completely different text that is long enough to be different.", type: "reply" },
      reasonCode: "wrong_answer",
      reason: "The tracking number was wrong",
      actor: "ray@company.com",
      settings,
    });
    expect(result.action).toBe("capture");
    if (result.action === "capture") {
      expect(result.changed).toBe(true);
      expect(result.body.reasonCode).toBe("wrong_answer");
      expect(result.body.reason).toBe("The tracking number was wrong");
    }
  });

  it("does not require reason when requireReason is off", () => {
    const s = { ...settings, requireReason: false };
    const result = decideOnSend({
      conversation,
      draft,
      send: { text: "Completely different text that is long enough to be different.", type: "reply" },
      reasonCode: null,
      reason: "",
      actor: "ray@company.com",
      settings: s,
    });
    expect(result.action).toBe("capture");
  });
});

describe("statusLine", () => {
  it("shows waiting when no draft", () => {
    expect(statusLine(null, null)).toBe("Waiting for a draft");
  });

  it("shows draft info", () => {
    const d: DraftState = { text: "Hello world this is a test", origin: "inserted", at: Date.now() };
    expect(statusLine(d, null)).toBe("Draft inserted · 6 words");
  });

  it("shows result after capture", () => {
    expect(statusLine(null, { kind: "edit", changed: true, dedup: false })).toBe("Captured · edit saved as a case");
    expect(statusLine(null, { kind: "approve", changed: false, dedup: false })).toBe("Sent as drafted · approved");
    expect(statusLine(null, { kind: "edit", changed: true, dedup: true })).toBe("Captured · already in the suite");
  });
});

describe("quickReasons", () => {
  it("returns support pack by default", () => {
    const reasons = quickReasons(settings);
    expect(reasons.length).toBe(8);
    expect(reasons[0].code).toBe("wrong_answer");
  });

  it("returns claims pack when configured", () => {
    const s = { ...settings, reasonPack: "claims" as const };
    const reasons = quickReasons(s);
    expect(reasons.length).toBe(8);
    expect(reasons[0].code).toBe("wrong_coverage_decision");
  });
});

describe("contextFrom", () => {
  it("maps messages to capture context", () => {
    const ctx = contextFrom(conversation);
    expect(ctx).toHaveLength(2);
    expect(ctx[0].role).toBe("customer");
    expect(ctx[0].author).toBe("dana@example.com");
    expect(ctx[1].role).toBe("note");
    expect(ctx[1].author).toBe("ray@company.com");
  });
});

describe("stripHtml", () => {
  it("strips HTML tags", () => {
    expect(stripHtml("<p>Hello <b>world</b></p>")).toBe("Hello world");
  });

  it("converts br to newlines", () => {
    expect(stripHtml("Line 1<br>Line 2")).toBe("Line 1\nLine 2");
  });

  it("decodes entities", () => {
    expect(stripHtml("Tom &amp; Jerry &quot;Buddy&quot;")).toBe('Tom & Jerry "Buddy"');
  });
});
