"use client";

import { useSyncExternalStore } from "react";

// One page lifetime, single-driver app. No persistent storage or global fetch interception.
let revision = 0;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};
export const panelRevision = () => revision;
export function usePanelRevision() {
  return useSyncExternalStore(subscribe, panelRevision, () => 0);
}

type Snapshot = { body: string; status: number; until: number };
const ready = new Map<string, Snapshot>();
const pending = new Map<string, Promise<Snapshot>>();
let forceOverview = false;
export function invalidatePanels(manual = false) {
  revision++;
  forceOverview = manual && typeof window !== "undefined" && window.location?.pathname === "/";
  ready.clear();
  pending.clear();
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
  if (version !== revision || !response.ok || body.length > 2_000_000 ||
      /no-store/i.test(control) || response.headers.get("X-Analytics-Cache") === "STALE") return item;
  let parsed;
  try { parsed = JSON.parse(body); } catch { return item; }
  if (parsed?.status !== "ok") return item;
  const now = Date.now();
  const generated = Date.parse(response.headers.get("X-Analytics-Generated-At") ?? "");
  const boundary = typeof parsed.cacheValidUntil === "number" ? parsed.cacheValidUntil : Date.parse(parsed.cacheValidUntil ?? "");
  const ttl = url.startsWith("/api/telemetry/car-comparison?") ? 300 : 120;
  const limit = Number(control.match(/(?:s-maxage|max-age)=(\d+)/i)?.[1] ?? ttl);
  item.until = Math.min(
    (Number.isFinite(generated) ? Math.min(now, generated) : now) + ttl * 1000,
    now + limit * 1000,
    Number.isFinite(boundary) ? boundary : Infinity
  );
  if (item.until <= now) return item;
  if (ready.size >= 36 && !ready.has(url)) ready.delete(ready.keys().next().value!);
  ready.set(url, item);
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
      const version = revision;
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
