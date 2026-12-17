"use client";

import { useSyncExternalStore } from "react";

// One page lifetime, single-driver app. No persistent storage or global fetch interception.
export type Source = "results" | "laps" | "setups" | "reference";
const dependencies = {
  overview: ["results"],
  analytics: ["results", "laps"],
  setup: ["results", "laps", "setups"],
  reference: ["reference"],
  traces: ["results", "laps", "reference"],
} satisfies Record<string, Source[]>;
type Group = keyof typeof dependencies;
const groups = Object.keys(dependencies) as Group[];
const revisions = { overview: 0, analytics: 0, setup: 0, reference: 0, traces: 0 };
function groupOf(url: string): Group {
  const path = url.split("?")[0];
  if (path === "/api/dashboard/overview") return "overview";
  if (path.startsWith("/api/setup/") || path === "/api/telemetry/plan") return "setup";
  if (path === "/api/telemetry/reference") return "reference";
  if (path === "/api/telemetry/race-debrief" || path === "/api/telemetry/active-week") return "traces";
  return "analytics";
}
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};
export const panelRevision = (group: Group = "analytics") => revisions[group];
export function usePanelRevision(group: Group = "analytics") {
  return useSyncExternalStore(subscribe, () => panelRevision(group), () => 0);
}

type Snapshot = { body: string; status: number; until: number };
const ready = new Map<string, Snapshot>();
const pending = new Map<string, Promise<Snapshot>>();
let forceOverview = false;
export function invalidatePanels(manual = false, sources?: Source[]) {
  const affected = groups.filter(group => manual || !sources || dependencies[group].some(source => sources.includes(source)));
  for (const group of affected) revisions[group]++;
  if (affected.includes("overview")) forceOverview = manual && typeof window !== "undefined" && window.location?.pathname === "/";
  for (const cache of [ready, pending]) {
    for (const url of cache.keys()) if (affected.includes(groupOf(url))) cache.delete(url);
  }
  listeners.forEach(listener => listener());
}

function current(url: string) {
  const item = ready.get(url);
  if (item && item.until > Date.now()) return item;
  ready.delete(url);
}
export function peekPanel<T>(url: string): T | null {
  const item = current(url);
  return item ? JSON.parse(item.body) as T : null;
}

async function request(url: string, version: number): Promise<Snapshot> {
  const response = await fetch(url);
  const body = await response.text();
  const item = { body, status: response.status, until: 0 };
  const control = response.headers.get("Cache-Control") ?? "";
  if (version !== panelRevision(groupOf(url)) || !response.ok || body.length > 2_000_000 ||
      /no-store/i.test(control) || response.headers.get("X-Analytics-Cache") === "STALE") return item;
  let parsed;
  try { parsed = JSON.parse(body); } catch { return item; }
  if (parsed?.status !== "ok") return item;
  const now = Date.now();
  const generated = Date.parse(response.headers.get("X-Analytics-Generated-At") ?? "");
  const boundary = typeof parsed.cacheValidUntil === "number" ? parsed.cacheValidUntil : Date.parse(parsed.cacheValidUntil ?? "");
  const ttl = url.startsWith("/api/telemetry/car-comparison?") ? 300 : 120;
  const limit = Number(control.match(/(?:s-maxage|max-age)=(\d+)/i)?.[1] ?? ttl);
  const age = Math.max(0, Number(response.headers.get("Age")) || 0) * 1000;
  item.until = Math.min(
    (Number.isFinite(generated) ? Math.min(now, generated) : now - age) + ttl * 1000,
    now - age + limit * 1000,
    Number.isFinite(boundary) ? boundary : Infinity
  );
  if (item.until <= now) return item;
  const keys = [url];
  if (url === "/api/telemetry/race-debrief" && parsed.selectedId) {
    keys.push(url + "?raceId=" + encodeURIComponent(parsed.selectedId));
  }
  for (const key of keys) {
    if (key !== url && (pending.has(key) || current(key))) continue;
    if (ready.size >= 36 && !ready.has(key)) ready.delete(ready.keys().next().value!);
    ready.set(key, item);
  }
  return item;
}

// Only for analytical JSON reads. Each caller owns its body, including concurrent callers.
// Private setup screens use their last snapshot for initial display and always revalidate.
export async function fetchPanel(url: string, options: { cache?: RequestCache } = {}) {
  if (forceOverview && url === "/api/dashboard/overview") {
    forceOverview = false;
    return fetch(url + "?refresh=1", { cache: "no-store" });
  }
  if (options.cache === "no-store" || /[?&]refresh=/.test(url)) return fetch(url, options);
  const hit = url.startsWith("/api/setup/") ? undefined : current(url);
  let item = hit;
  if (!item) {
    let work = pending.get(url);
    if (!work) {
      const version = panelRevision(groupOf(url));
      work = request(url, version).finally(() => {
        if (pending.get(url) === work) pending.delete(url);
      });
      pending.set(url, work);
    }
    item = await work;
  }
  const headers = new Headers({ "Content-Type": "application/json" });
  if (!item.until || item.until <= Date.now()) headers.set("Cache-Control", "no-store");
  else headers.set("X-Panel-Expires", String(item.until));
  return new Response(item.body || null, { status: item.status, headers });
}
