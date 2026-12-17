import { measure } from "@/lib/analytics-metrics";
import { CACHE_TAGS, cachedJson } from "@/lib/cache";
import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase-admin";

type SyncRun = { sync_type: string; status: string; started_at: string; finished_at: string | null; error_message: string | null };
const latest = (runs: SyncRun[], types: string[], completed = false) => runs.find((run) => types.includes(run.sync_type) && (!completed || run.status === "completed")) ?? null;

export async function GET() {
  return measure("sync/status", handleStatus);
}

async function handleStatus() {
  try {
    const { data, error } = await supabaseAdmin.rpc("analytics_sync_snapshot");
    if (error || !data) throw new Error("Falha ao consultar o status.");
    const types = ["full", "catalog", "laps_incremental", "incremental", "garage61_laps_bookmarklet", "telemetry"];
    const runs = (data.runs ?? []) as SyncRun[];
    const attempt = latest(runs, types);
    const success = latest(runs, types, true);
    const recentFailure = runs.find((run) =>
      types.includes(run.sync_type) &&
      run.status === "error" &&
      new Date(run.started_at).getTime() >= Date.now() - 24 * 60 * 60_000
    ) ?? null;

    const latestLapAt = data.laps ?? null;
    const latestRunAt = success?.finished_at ?? null;
    const lastTelemetryAt = latestLapAt && latestRunAt
      ? (latestLapAt > latestRunAt ? latestLapAt : latestRunAt)
      : (latestLapAt ?? latestRunAt);

    const { driver, lastSeen: agentLastSeenAt, usage: agentToday, changes } = data;
    return cachedJson({ status: "ok", driver, changes, sources: {
      telemetry: { lastSuccessAt: lastTelemetryAt, lastLapAt: latestLapAt },
      results: { lastImportAt: data.results ?? null },
      agent: {
        lastSeenAt: agentLastSeenAt,
        todayRequests: Number(agentToday?.requests ?? 0),
        todayBytes: Number(agentToday?.bytes ?? 0),
        dailyByteLimit: 25 * 1024 * 1024,
      },
      garage61: {
        lastSuccessAt: lastTelemetryAt,
        latestStatus: attempt?.status ?? "unknown",
        latestError: attempt?.status === "error" ? attempt.error_message : null,
        recentError: recentFailure ? { at: recentFailure.started_at, message: recentFailure.error_message } : null,
      },
      irstats: { lastImportAt: data.results ?? null },
      references: { lastImportAt: data.reference ?? null },
      setups: { lastImportAt: data.setups ?? null },
    } }, { sMaxAge: 30, swr: 60, tags: [CACHE_TAGS.syncStatus] });
  } catch (error) {
    return NextResponse.json({ status: "error", message: error instanceof Error ? error.message : String(error) }, { status: 500 });
  }
}
