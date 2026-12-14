"use client";

import { invalidatePanels } from "./panel-cache";
import { useEffect, useState } from "react";

/** Contrato de /api/sync/status (app/api/sync/status/route.ts). */
export type SyncStatusPayload = {
  status: string;
  driver?: { name: string; iracingId: string | null } | null;
  sources?: {
    telemetry?: { lastSuccessAt: string | null };
    results?: { lastImportAt: string | null };
    agent?: { lastSeenAt: string | null; todayRequests: number; todayBytes: number; dailyByteLimit: number };
    garage61: { lastSuccessAt: string | null; latestStatus: string; latestError: string | null; recentError: { at: string; message: string | null } | null };
    irstats: { lastImportAt: string | null };
    references?: { lastImportAt: string | null };
    setups: { lastImportAt: string | null };
  };
};

/** Uma única requisição a /api/sync/status por carregamento de página, compartilhada entre o
 * cabeçalho (AppHeader) e o DataFreshness das telas antigas -- os dois leem a mesma promessa em vez
 * de disparar duas chamadas. `refreshSyncStatus()` invalida depois de um "Atualizar dados". */
let pending: Promise<SyncStatusPayload | null> | null = null;
let lastLoadAt = 0;
let sourceKey: string | undefined;
function observeSources(payload: SyncStatusPayload, force = false) {
  const s = payload.sources;
  if (!s) { if (force) invalidatePanels(true); return; }
  // A heartbeat or a retry alone is not evidence of new analytical data.
  const next = JSON.stringify([payload.driver?.iracingId, s.telemetry?.lastSuccessAt,
    s.results?.lastImportAt, s.setups?.lastImportAt, s.references?.lastImportAt]);
  const changed = sourceKey !== undefined && next !== sourceKey;
  sourceKey = next;
  if (changed || force) invalidatePanels(force);
}
const listeners = new Set<(payload: SyncStatusPayload | null) => void>();

function load() {
  if (pending) return pending;
  lastLoadAt = Date.now();
  const request: Promise<SyncStatusPayload | null> = fetch("/api/sync/status")
    .then((response) => response.json() as Promise<SyncStatusPayload>)
    .then((payload) => {
      if (payload.status !== "ok") return null;
      if (pending === request) observeSources(payload);
      return payload;
    })
    .catch(() => null);
  pending = request;
  return request;
}

export function acceptManualStatus(payload: SyncStatusPayload) {
  pending = Promise.resolve(payload);
  lastLoadAt = Date.now();
  observeSources(payload, true);
  listeners.forEach(listener => listener(payload));
}

export function refreshSyncStatus() {
  pending = null;
  const work = load();
  void work.then(payload => { if (work === pending) listeners.forEach(listener => listener(payload)); });
}

/** `undefined` = ainda carregando; `null` = a rota falhou ou respondeu erro. */
export function useSyncStatus() {
  const [data, setData] = useState<SyncStatusPayload | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    const listener = (payload: SyncStatusPayload | null) => { if (alive) setData(payload); };
    listeners.add(listener);
    const work = load();
    void work.then(payload => { if (work === pending) listener(payload); });
    const revalidate = () => {
      if (document.visibilityState === "visible" && Date.now() - lastLoadAt >= 60_000) refreshSyncStatus();
    };
    const timer = window.setInterval(revalidate, 120_000);
    window.addEventListener("focus", revalidate);
    document.addEventListener("visibilitychange", revalidate);
    return () => {
      alive = false; listeners.delete(listener); window.clearInterval(timer);
      window.removeEventListener("focus", revalidate);
      document.removeEventListener("visibilitychange", revalidate);
    };
  }, []);
  return data;
}
