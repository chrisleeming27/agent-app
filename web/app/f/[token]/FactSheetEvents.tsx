"use client";

import { useEffect } from "react";

import { anonClient } from "@/lib/supabase/anon";

// CHR-36: count fact-sheet views and PDF downloads for the agent.
//
// No personal data: the browser keeps a random ID for 30 minutes and sends it
// with each event. The database stores only a salted hash of it (wiped after
// 30 minutes) to count repeat loads once. Repeat loads within 30 minutes
// aren't even sent.
//
// The agent's own views: the agent app opens this page with ?from=agent.
// That browser then remembers the sheet as the agent's own and never counts
// it, and the marker is removed from the address bar so a link copied from
// there still counts. (Agents have no session on this site, so a marker is
// the only signal; the database also ignores the owner if a session exists.)
// A buyer could add the marker to avoid being counted; that only undercounts.
//
// Everything here fails quietly: if the migration isn't applied, or storage
// is blocked, the page works exactly as before.

const WINDOW_MS = 30 * 60 * 1000;
const VISITOR_KEY = "kmh-visitor";
const viewedKey = (token: string) => `kmh-viewed:${token}`;
const ownKey = (token: string) => `kmh-own:${token}`;
const sentThisLoad = new Set<string>();
let client: ReturnType<typeof anonClient> | null = null;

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

// The browser's random ID, renewed every 30 minutes. Null if storage is blocked.
function visitorId(s: Storage | null): string | null {
  if (!s) return null;
  try {
    const saved = JSON.parse(s.getItem(VISITOR_KEY) ?? "null") as { id: string; exp: number } | null;
    if (saved && saved.exp > Date.now()) return saved.id;
    const id = randomId();
    s.setItem(VISITOR_KEY, JSON.stringify({ id, exp: Date.now() + WINDOW_MS }));
    return id;
  } catch {
    return null;
  }
}

function isOwn(s: Storage | null, token: string): boolean {
  try {
    return s?.getItem(ownKey(token)) === "1";
  } catch {
    return false;
  }
}

async function send(token: string, kind: "view" | "pdf") {
  try {
    client ??= anonClient();
    await client.rpc("record_fact_sheet_event", { p_qr_token: token, p_kind: kind, p_visitor: visitorId(store()) });
  } catch {
    // Counting is best-effort; never get in the buyer's way.
  }
}

export function recordPdfDownload(token: string) {
  if (isOwn(store(), token)) return;
  void send(token, "pdf");
}

export function FactSheetEvents({ token }: { token: string }) {
  useEffect(() => {
    const s = store();
    const url = new URL(window.location.href);
    if (url.searchParams.get("from") === "agent") {
      try {
        s?.setItem(ownKey(token), "1");
      } catch {}
      url.searchParams.delete("from");
      window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
      return;
    }
    if (isOwn(s, token) || sentThisLoad.has(token)) return;
    sentThisLoad.add(token);
    try {
      const last = Number(s?.getItem(viewedKey(token)) ?? 0);
      if (Date.now() - last < WINDOW_MS) return;
      s?.setItem(viewedKey(token), String(Date.now()));
    } catch {}
    void send(token, "view");
  }, [token]);
  return null;
}
