import type { CaptureResult } from "@overturn-ai/shared";
import {
  type AppSettings,
  createDraftDetector,
  type DraftState,
  decideOnSend,
  quickReasons,
  settingsFrom,
  statusLine,
  type ConversationSnapshot,
} from "./capture";

interface FrontSDK {
  conversations: {
    get(id: string): Promise<FrontConversation>;
    on(event: string, handler: (data: unknown) => void): void;
  };
  messages: {
    list(conversationId: string): Promise<FrontMessage[]>;
  };
  settings: {
    get(): Promise<Record<string, unknown>>;
  };
  users: {
    me(): Promise<{ email: string; name: string }>;
  };
}

interface FrontConversation {
  id: string;
  subject: string | null;
  from: { email: string; name: string } | null;
  url: string | null;
}

interface FrontMessage {
  id: string;
  body: string;
  type: string;
  from: { email?: string; name?: string } | null;
  isAgent: boolean;
  createdAt: string;
}

declare global {
  interface Window {
    Front: { init(): FrontSDK };
  }
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, string> = {},
  text?: string,
) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text !== undefined) e.textContent = text;
  return e;
}

async function main(): Promise<void> {
  const sdk = window.Front.init();
  const rawSettings = await sdk.settings.get();
  const settings: AppSettings = settingsFrom(rawSettings);
  const detector = createDraftDetector({ minDraftChars: settings.minDraftChars });

  const root = document.getElementById("app")!;
  const status = el("div", { class: "status" }, "Waiting for a draft");
  let reasonCode: string | null = null;
  const quick = el("div", { class: "quick", role: "radiogroup", "aria-label": "Why did you change it?" });
  const chips: HTMLButtonElement[] = [];
  for (const q of quickReasons(settings)) {
    const b = el("button", { type: "button", class: "chip", "data-code": q.code }, q.label) as HTMLButtonElement;
    b.addEventListener("click", () => {
      reasonCode = reasonCode === q.code ? null : q.code;
      for (const c of chips) c.classList.toggle("on", c.dataset.code === reasonCode);
    });
    chips.push(b);
    quick.appendChild(b);
  }
  const reason = el("textarea", { class: "reason", rows: "2", placeholder: "Anything else? Optional." }) as HTMLTextAreaElement;
  const mark = el("button", { type: "button", class: "link" }, "Use the current text as the draft");
  const note = el("div", { class: "note" }, "");
  root.append(status, quick, reason, mark, note);

  let lastResult: { kind: string; changed: boolean; dedup: boolean } | null = null;
  const render = (): void => {
    status.textContent = statusLine(detector.current(), lastResult);
  };

  const conv = await sdk.conversations.get("current");
  const messages = await sdk.messages.list(conv.id);
  const conversation: ConversationSnapshot = {
    id: conv.id,
    subject: conv.subject,
    requesterEmail: conv.from?.email ?? null,
    requesterName: conv.from?.name ?? null,
    messages: messages.map((m) => ({
      id: m.id,
      body: m.body,
      type: m.type,
      authorName: m.from?.name ?? null,
      authorEmail: m.from?.email ?? null,
      isAgent: m.isAgent,
      createdAt: m.createdAt,
    })),
    url: conv.url,
  };

  try {
    const resp = await fetch(
      `${settings.baseUrl}/v1/runs?externalId=${encodeURIComponent(`ic:${conv.id}`)}&agent=${encodeURIComponent(settings.agent)}&limit=1`,
      { headers: { Authorization: `Bearer ${rawSettings.overturn_api_key}` } },
    );
    if (resp.ok) {
      const data = (await resp.json()) as { items: Array<{ id: string; output: unknown; agent: string }> };
      const run = data.items[0];
      if (run && typeof run.output === "string" && run.output.trim()) {
        detector.set({ text: run.output, origin: "recorded", runId: run.id, at: Date.now() });
      }
    }
  } catch {
    // no recorded draft
  }

  sdk.conversations.on("message.created", (data) => {
    const msg = data as { body?: string; type?: string };
    if (msg.body && msg.type === "reply") {
      if (detector.onComposer(msg.body)) render();
    }
  });

  mark.addEventListener("click", async () => {
    const msgs = await sdk.messages.list(conv.id);
    const last = msgs[msgs.length - 1];
    if (last && last.body.trim()) {
      detector.set({ text: last.body, origin: "manual", at: Date.now() });
      lastResult = null;
      render();
    }
  });

  render();

  sdk.conversations.on("message.sending", async (data) => {
    const draft: DraftState | null = detector.current();
    if (!draft) return;
    const msg = data as { body?: string; type?: string };
    const sendText = msg.body ?? "";
    const sendType = msg.type ?? "reply";

    const decision = decideOnSend({
      conversation,
      draft,
      send: { text: sendText, type: sendType },
      reasonCode,
      reason: reason.value,
      actor: (await sdk.users.me()).email,
      settings,
      now: Date.now(),
    });

    if (decision.action === "skip") return;
    if (decision.action === "need-reason") {
      chips[0]?.focus();
      throw new Error("Overturn: pick why you changed the reply in the Overturn panel (one click).");
    }

    try {
      const resp = await fetch(`${settings.baseUrl}/v1/capture`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${rawSettings.overturn_api_key}`,
        },
        body: JSON.stringify(decision.body),
      });
      const r = (await resp.json()) as CaptureResult;
      lastResult = { kind: r.kind, changed: r.changed, dedup: r.deduplicated };
      note.textContent = r.changed && r.case ? `Case: ${r.case.title}` : "";
      reason.value = "";
      reasonCode = null;
      for (const c of chips) c.classList.remove("on");
      detector.set(null);
      render();
    } catch (e) {
      note.textContent = `Overturn could not save this correction (${(e as { status?: number }).status ?? "network"}).`;
    }
  });
}

void main();
