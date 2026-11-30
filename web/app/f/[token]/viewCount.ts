// CHR-36: count fact sheet views and Download PDF taps, without storing
// anything about the visitor.
//
// - Repeat loads from the same browser within 30 minutes count once: the
//   browser keeps a random visitor key for 30 minutes, then makes a new one.
//   The server drops a repeat of the same kind with the same key.
// - The agent's own views don't count. The agent app opens the fact sheet
//   with "#agent" on the end; this browser then remembers (for that fact
//   sheet) that it belongs to the agent and never counts it. Links the agent
//   shares never carry "#agent", and the fragment never reaches the server.

const VISITOR_KEY = "kmh-visitor";
const AGENT_KEY = "kmh-agent-sheets";
const WINDOW_MS = 30 * 60 * 1000;

function store(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function randomId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

function visitorKey(): string | null {
  const s = store();
  if (!s) return null;
  try {
    const saved = JSON.parse(s.getItem(VISITOR_KEY) ?? "null") as { id?: string; until?: number } | null;
    if (saved?.id && typeof saved.until === "number" && saved.until > Date.now()) return saved.id;
    const id = randomId();
    s.setItem(VISITOR_KEY, JSON.stringify({ id, until: Date.now() + WINDOW_MS }));
    return id;
  } catch {
    return null;
  }
}

function agentSheets(): string[] {
  try {
    const v = JSON.parse(store()?.getItem(AGENT_KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

/** True if this browser opened the fact sheet from the agent app. Call once on load. */
export function markAgentFromUrl(token: string): boolean {
  if (window.location.hash === "#agent") {
    const list = agentSheets();
    if (!list.includes(token)) {
      try {
        store()?.setItem(AGENT_KEY, JSON.stringify([...list, token].slice(-50)));
      } catch {}
    }
    history.replaceState(history.state, "", window.location.pathname + window.location.search);
    return true;
  }
  return agentSheets().includes(token);
}

export function isAgentBrowser(token: string): boolean {
  return agentSheets().includes(token);
}

export function countEvent(token: string, kind: "view" | "pdf"): void {
  if (isAgentBrowser(token)) return;
  try {
    fetch("/api/fact-sheet-event", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token, kind, visitor: visitorKey() }),
      keepalive: true,
    }).catch(() => {});
  } catch {}
}
